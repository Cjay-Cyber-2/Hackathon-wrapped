import { getStore } from '@netlify/blobs';
import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';

// Tried in order; a second pass covers short gateway hiccups (for example during a deploy).
// Haiku first: it writes a good story at a small cost, so the free credits last through the year.
const MODELS = ['claude-haiku-5-5', 'claude-haiku-4-5'];
// A hard cap on AI calls keeps the site within its free credits. Past it, wraps still work without AI words.
const AI_CALL_CAP = 90;

function brief(stats, name) {
  return {
    name,
    year: stats.year,
    hackathons_joined: stats.joined,
    hackathons_submitted_to: stats.submitted,
    ship_rate_percent: stats.shipRate,
    hackathons_won: stats.winsCount,
    prizes: stats.prizes,
    busiest_month: stats.busiestMonth,
    active_months: stats.activeMonths,
    top_tech: stats.topTech.map((t) => t.name),
    hackathon_themes: stats.topThemes.map((t) => t.name),
    teammates: stats.teammateCount,
    solo_projects: stats.soloProjects,
    prize_pools_entered_usd: stats.prizePoolUSD,
    total_registrants_in_their_hackathons: stats.rivals,
    hackathons: stats.hackathons.slice(0, 25).map((h) => `${h.title}${h.submitted ? ' (submitted)' : ' (joined, no submission)'}${h.won ? ' (won)' : ''}`),
    projects: stats.projects.slice(0, 15).map((p) => `${p.title}: ${p.tagline || ''}`.slice(0, 160)),
    archetype: stats.archetype.name,
  };
}

const SYSTEM = `You write the words for "Hack Unwrapped", a playful year-in-review of someone's hackathons.
Rules:
- Use ONLY the facts given. Never invent hackathons, projects, prizes, numbers or teammates.
- Be warm, witty and specific. Light teasing is welcome, cruelty is not. No profanity. Nothing about looks, identity, health or money troubles.
- If they joined few hackathons or none, be encouraging and funny about it.
- Speak to them as "you". When you need a third person, use their first name or "they". Never guess he or she.
- Keep every field short. Reply with JSON only, no markdown.`;

const SHAPE = `{
 "headline": "a 3-7 word title for their year",
 "archetype_blurb": "1-2 sentences on why the archetype fits, citing their numbers",
 "personality": "2 sentences describing their hacker personality from the facts",
 "superpower": "max 6 words",
 "kryptonite": "max 6 words",
 "roast": "2 short sentences of affectionate roast grounded in the facts",
 "genres": [{"name": "build genre e.g. AI agents, Web3, Health, Dev tools, Games", "share": 0-100}],
 "project_vibes": "1 sentence on what their project names/taglines say about them (or about their lack of projects)",
 "prophecy": "1-2 sentence playful prediction for their next year of hacking",
 "next_challenge": "one concrete, kind goal for next year"
}`;


function aiStore() {
  try {
    return getStore({ name: 'ai', consistency: 'strong' });
  } catch {
    return null;
  }
}

export async function writeStory(stats, name) {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_BASE_URL && !process.env.NETLIFY_AI_GATEWAY_KEY) {
    return { error: 'ai_unavailable' };
  }
  // AI Gateway injects ANTHROPIC_API_KEY and ANTHROPIC_BASE_URL, so the SDK needs no arguments.
  // NETLIFY_AI_GATEWAY_KEY/URL are the gateway's own always-present pair, used if the first pair is missing.
  const client =
    process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_BASE_URL
      ? new Anthropic()
      : new Anthropic({ apiKey: process.env.NETLIFY_AI_GATEWAY_KEY || process.env.ANTHROPIC_API_KEY, baseURL: process.env.NETLIFY_AI_GATEWAY_URL || process.env.ANTHROPIC_BASE_URL });
  const facts = JSON.stringify(brief(stats, name));
  const db = aiStore();
  const cacheKey = 'story/' + createHash('sha256').update(facts).digest('hex').slice(0, 32);
  if (db) {
    try {
      const hit = await db.get(cacheKey, { type: 'json' });
      if (hit) return hit;
      const used = Number((await db.get('calls')) || 0);
      if (used >= AI_CALL_CAP) return { error: 'ai_budget' };
      await db.set('calls', String(used + 1));
    } catch (e) {
      console.warn(`[ai] budget store: ${String(e?.message || e).slice(0, 120)}`);
    }
  }
  const user = `Facts (JSON):\n${facts}\n\nReturn exactly this JSON shape:\n${SHAPE}\nGenres: 2-4 entries summing to 100, inferred from project taglines, hackathon names and themes.`;
  let lastErr;
  const started = Date.now();
  for (const model of MODELS) {
    try {
      const msg = await client.messages.create(
        { model, max_tokens: 900, system: SYSTEM, messages: [{ role: 'user', content: user }] },
        { timeout: 18000, maxRetries: 0 }
      );
      const text = msg.content.map((c) => c.text || '').join('');
      const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
      const out = { ...json, model };
      if (db) await db.setJSON(cacheKey, out).catch(() => {});
      return out;
    } catch (e) {
      lastErr = e;
      console.warn(`[ai] ${model} failed: ${String(e?.message || e).slice(0, 160)}`);
      if (Date.now() - started > 40000) break;
      await new Promise((r) => setTimeout(r, 600));
    }
  }
  return { error: 'ai_failed', detail: String(lastErr?.message || lastErr).slice(0, 200) };
}
