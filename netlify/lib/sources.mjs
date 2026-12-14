import { getStore } from '@netlify/blobs';
import { fetchDevpost, parseDevpostUser } from './devpost.mjs';
import { fetchDevfolio, fetchLablab, fetchDorahacks, parseDevfolioUser, parseLablabUser, parseDorahacksUser } from './others.mjs';

export const PLATFORMS = {
  devpost: { label: 'Devpost', parse: parseDevpostUser, fetch: fetchDevpost },
  devfolio: { label: 'Devfolio', parse: parseDevfolioUser, fetch: fetchDevfolio },
  lablab: { label: 'lablab.ai', parse: parseLablabUser, fetch: fetchLablab },
  dorahacks: { label: 'DoraHacks', parse: parseDorahacksUser, fetch: fetchDorahacks },
};

// Route pasted links to the right platform.
export function routeLinks(text) {
  const out = {};
  for (const tok of String(text || '').split(/[\s,]+/)) {
    if (/devpost\.com/i.test(tok)) out.devpost ||= parseDevpostUser(tok);
    else if (/devfolio\.co/i.test(tok)) out.devfolio ||= parseDevfolioUser(tok);
    else if (/lablab\.ai/i.test(tok)) out.lablab ||= parseLablabUser(tok);
    else if (/dorahacks\.io/i.test(tok)) out.dorahacks ||= parseDorahacksUser(tok);
  }
  return out;
}

function store(name) {
  try {
    return getStore({ name, consistency: 'strong' });
  } catch {
    return null;
  }
}

const CACHE_MS = 3 * 60 * 60 * 1000;

export async function readSource(platform, username, { pages } = {}) {
  const p = PLATFORMS[platform];
  if (pages) {
    // Pages the visitor's own browser read for us; never cached, never mixed with other visitors.
    try {
      return { status: 'ok', via: 'browser', ...(await p.fetch(username, { pages })) };
    } catch (e) {
      return { platform, username, status: e.code || 'error', message: e.message || 'Could not read those pages', hackathons: [], projects: [] };
    }
  }
  const cache = store('profile-cache');
  const key = `v2/${platform}/${username.toLowerCase()}`; // bump when a reader changes
  if (cache) {
    try {
      const hit = await cache.get(key, { type: 'json' });
      if (hit && Date.now() - hit.cachedAt < CACHE_MS) return { ...hit.data, cached: true };
    } catch {}
  }
  let data;
  try {
    data = { status: 'ok', ...(await p.fetch(username)) };
  } catch (e) {
    data = { platform, username, status: e.code || 'error', message: e.message || 'Could not read this profile', hackathons: [], projects: [] };
  }
  if (cache && data.status === 'ok') {
    try {
      await cache.setJSON(key, { cachedAt: Date.now(), data });
    } catch {}
  }
  return data;
}

export const wraps = () => store('wraps');
