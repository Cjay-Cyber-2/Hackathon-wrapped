import { PLATFORMS, readSource, routeLinks, wraps } from '../lib/sources.mjs';
import { computeStats } from '../lib/stats.mjs';
import { writeStory } from '../lib/ai.mjs';
import { mlhEventNames } from '../lib/mlh.mjs';

const id = () => {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (const b of crypto.getRandomValues(new Uint8Array(8))) s += a[b % a.length];
  return s;
};

export default async (req) => {
  if (req.method !== 'POST') return Response.json({ error: 'POST only' }, { status: 405 });
  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Bad request' }, { status: 400 });
  }
  const year = [2025, 2026].includes(Number(body.year)) ? Number(body.year) : 2026;
  const handles = { ...routeLinks(body.links) };
  for (const k of Object.keys(PLATFORMS)) {
    if (body[k]) {
      const h = PLATFORMS[k].parse(body[k]);
      if (h) handles[k] = h;
    }
  }
  // Devpost pages read in the visitor's own browser by the Devpost reader bookmark.
  let devpostPages = null;
  if (body.devpostPages && typeof body.devpostPages === 'object') {
    const entries = Object.entries(body.devpostPages).filter(([u, h]) => typeof h === 'string' && /^https:\/\/([a-z0-9-]+\.)?devpost\.com\//i.test(u)).slice(0, 60);
    if (entries.length) devpostPages = Object.fromEntries(entries);
    const h = PLATFORMS.devpost.parse(body.devpostUser || '');
    if (devpostPages && h) handles.devpost = h;
  }
  const chosen = Object.entries(handles).filter(([, v]) => v);
  if (!chosen.length) return Response.json({ error: 'Add at least one profile.' }, { status: 400 });

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o) => controller.enqueue(enc.encode(JSON.stringify(o) + '\n'));
      try {
        send({ type: 'start', platforms: chosen.map(([k, v]) => ({ platform: k, label: PLATFORMS[k].label, username: v })) });
        const mlhP = mlhEventNames(year).catch(() => new Set());
        const sources = await Promise.all(
          chosen.map(async ([k, v]) => {
            const s = await readSource(k, v, k === 'devpost' && devpostPages ? { pages: devpostPages } : {});
            send({
              type: 'source',
              platform: k,
              label: PLATFORMS[k].label,
              status: s.status,
              message: s.message || null,
              hackathons: s.hackathons?.length || 0,
              projects: s.projects?.length || 0,
            });
            return s;
          })
        );
        const ok = sources.filter((s) => s.status === 'ok');
        const name = ok.find((s) => s.name)?.name || chosen[0][1];
        const avatar = ok.find((s) => s.avatar)?.avatar || null;
        const stats = computeStats(sources, year, await mlhP);
        send({ type: 'stats', stats });
        const ai = ok.length ? await writeStory(stats, name) : { error: 'no_sources' };
        send({ type: 'ai', ai });
        const wrap = {
          id: id(),
          createdAt: new Date().toISOString(),
          name,
          avatar,
          year,
          stats,
          ai,
          sources: sources.map((s) => ({
            platform: s.platform,
            label: PLATFORMS[s.platform]?.label,
            username: s.username,
            profileUrl: s.profileUrl || null,
            status: s.status,
            message: s.message || null,
            partial: !!s.partial,
            allTime: s.allTime || null,
          })),
        };
        const st = wraps();
        if (st && ok.length) {
          try {
            await st.setJSON(wrap.id, wrap);
          } catch {
            wrap.id = null;
          }
        } else wrap.id = null;
        send({ type: 'done', wrap });
      } catch (e) {
        send({ type: 'error', error: 'Something broke while reading your profiles. Please try again.' });
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } });
};

export const config = { path: '/api/wrap', method: 'POST' };
