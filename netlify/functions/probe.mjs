// Diagnostics for platform readers: shows what a public profile page exposes (shape only).
import { getText } from '../lib/util.mjs';
import { embeddedJSON, shapeSummary } from '../lib/embedded.mjs';
import { PLATFORMS, readSource } from '../lib/sources.mjs';

const URLS = {
  devfolio: (u) => [`https://devfolio.co/@${u}`, `https://devfolio.co/@${u}/projects`],
  lablab: (u) => [`https://lablab.ai/u/@${u}`],
  dorahacks: (u) => [`https://dorahacks.io/hacker/${u}`],
  devpost: (u) => [`https://devpost.com/${u}`],
};

const RAW = [
  'https://devpost.com/chijiokejoseph2022',
  'https://devpost.com/api/hackathons?search=hack',
  'https://devpost.com/software/search?query=ai',
  'https://devfolio.co/@dhananjaypai08',
  'https://lablab.ai/u/@robie',
  'https://dorahacks.io/hacker/test',
  'https://mlh.io/seasons/2026/events',
];
const AGENTS = {
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  bot: 'HackUnwrapped/1.0 (+https://hack-unwrapped.netlify.app)',
};

async function raw(list) {
  const out = [];
  for (const u of list.length ? list : RAW) {
    for (const [name, ua] of Object.entries(AGENTS)) {
      try {
        const r = await fetch(u, { headers: { 'User-Agent': ua, Accept: 'text/html,application/json;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(10000) });
        const t = await r.text();
        out.push({ u, ua: name, status: r.status, server: r.headers.get('server'), cf: !!r.headers.get('cf-ray'), len: t.length, title: (t.match(/<title[^>]*>([^<]*)/i) || [])[1]?.slice(0, 80), body: t.length < 2000 ? t : t.slice(0, 300) });
      } catch (e) {
        out.push({ u, ua: name, error: e.message });
      }
    }
  }
  return out;
}

export default async (req) => {
  const url = new URL(req.url);
  if (url.searchParams.get('mode') === 'ai') {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic();
    const env = { key: !!process.env.ANTHROPIC_API_KEY, base: process.env.ANTHROPIC_BASE_URL || null, gw: process.env.NETLIFY_AI_GATEWAY_URL || null };
    const out = [];
    for (const model of url.searchParams.getAll('m')) {
      const t = Date.now();
      try {
        const r = await client.messages.create({ model, max_tokens: 20, messages: [{ role: 'user', content: 'Say hi' }] }, { timeout: 20000, maxRetries: 0 });
        out.push({ model, ok: true, ms: Date.now() - t, text: r.content?.[0]?.text });
      } catch (e) { out.push({ model, ok: false, ms: Date.now() - t, err: String(e.message).slice(0, 200) }); }
    }
    return Response.json({ env, out });
  }
  if (url.searchParams.get('mode') === 'raw') return Response.json(await raw(url.searchParams.getAll('u')));
  const platform = url.searchParams.get('platform');
  const user = PLATFORMS[platform]?.parse(url.searchParams.get('user') || '');
  if (!user) return Response.json({ error: 'platform and user required' }, { status: 400 });
  if (url.searchParams.get('mode') === 'js') {
    // List the page's scripts and pull API-looking strings out of them.
    const page = url.searchParams.get('u');
    const html = await getText(page);
    const srcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => new URL(m[1], page).href);
    const re = new RegExp(url.searchParams.get('re') || 'api[^"\'`\\s]{0,80}', 'g');
    const hits = {};
    for (const s of srcs) {
      try {
        const js = await getText(s);
        const found = [...new Set([...js.matchAll(re)].map((m) => js.slice(Math.max(0, m.index - 60), m.index + 140)))].slice(0, 25);
        if (found.length) hits[s.split('/').pop()] = found;
      } catch (e) { hits[s] = 'err ' + e.message; }
    }
    return Response.json({ n: srcs.length, hits });
  }
  if (url.searchParams.get('mode') === 'dump') {
    const trim = (v, d = 0) =>
      Array.isArray(v) ? v.slice(0, 2).map((x) => trim(x, d + 1)).concat(v.length > 2 ? [`…${v.length}`] : [])
      : v && typeof v === 'object' ? (d > 9 ? '{…}' : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x, d + 1)])))
      : typeof v === 'string' ? v.slice(0, 70) : v;
    const out = [];
    const custom = url.searchParams.getAll('u').filter((x) => /^https:\/\/devfolio\.co\//.test(x));
    for (const u of custom.length ? custom : URLS[platform](encodeURIComponent(user))) {
      try { const pp = embeddedJSON(await getText(u))[0]?.props?.pageProps; const q = url.searchParams.get('q'); out.push({ u, keys: pp?.dehydratedState?.queries?.map((x) => x.queryKey), data: q == null ? trim(pp) : trim(pp?.dehydratedState?.queries?.[Number(q)]?.state?.data, -4) }); } catch (e) { out.push({ u, error: e.message }); }
    }
    return Response.json(out);
  }
  if (url.searchParams.get('mode') === 'read') return Response.json(await readSource(platform, user));
  const out = [];
  for (const u of URLS[platform](encodeURIComponent(user))) {
    try {
      const html = await getText(u);
      const blobs = embeddedJSON(html);
      const grep = url.searchParams.get('grep');
      const snippets = grep
        ? [...html.matchAll(new RegExp(`.{0,200}${grep.replace(/[^\w-]/g, '')}.{0,200}`, 'g'))].slice(0, 8).map((m) => m[0])
        : [];
      out.push({ url: u, length: html.length, blobs: blobs.length, shapes: blobs.slice(0, 6).map((b) => shapeSummary(b)), snippets, head: html.slice(0, Number(url.searchParams.get('head') || 0)) });
    } catch (e) {
      out.push({ url: u, error: e.message, code: e.code });
    }
  }
  return Response.json(out);
};

export const config = { path: '/api/probe', method: 'GET' };
