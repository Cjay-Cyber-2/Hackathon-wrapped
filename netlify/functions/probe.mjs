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

export default async (req) => {
  const url = new URL(req.url);
  const platform = url.searchParams.get('platform');
  const user = PLATFORMS[platform]?.parse(url.searchParams.get('user') || '');
  if (!user) return Response.json({ error: 'platform and user required' }, { status: 400 });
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
