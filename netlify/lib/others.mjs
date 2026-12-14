import * as cheerio from 'cheerio';
import { getText, cleanText, SourceError } from './util.mjs';
import { embeddedJSON, extractProjects, extractHackathons } from './embedded.mjs';

const handle = (s) => String(s || '').trim().replace(/^@/, '');

export function parseDevfolioUser(input) {
  const s = String(input || '').trim();
  const m = s.match(/devfolio\.co\/@([A-Za-z0-9_.-]+)/i);
  if (m) return m[1];
  return /^@?[A-Za-z0-9_.-]{1,60}$/.test(s) ? handle(s) : null;
}
export function parseLablabUser(input) {
  const s = String(input || '').trim();
  const m = s.match(/lablab\.ai\/u\/@?([A-Za-z0-9_.-]+)/i);
  if (m) return m[1];
  return /^@?[A-Za-z0-9_.-]{1,60}$/.test(s) ? handle(s) : null;
}
export function parseDorahacksUser(input) {
  const s = String(input || '').trim();
  const m = s.match(/dorahacks\.io\/(?:hacker|profile|user)\/@?([A-Za-z0-9_.-]+)/i);
  if (m) return m[1];
  return /^@?[A-Za-z0-9_.-]{1,60}$/.test(s) ? handle(s) : null;
}

function statsFromText(text) {
  const n = (re) => {
    const m = text.match(re);
    return m ? Number(m[1].replace(/,/g, '')) : null;
  };
  return {
    projects: n(/(\d[\d,]*)\s*projects?\b/i),
    wins: n(/(\d[\d,]*)\s*(?:prizes?|wins?)\b/i),
    hackathons: n(/(\d[\d,]*)\s*hackathons?\b(?!\s*org)/i),
  };
}

function finish(platform, username, profileUrl, html, blobs, linkFor) {
  const $ = cheerio.load(html);
  const name = cleanText($('h1').first().text()) || username;
  const text = cleanText($('main').text() || $('body').text());
  const projects = extractProjects(blobs, platform, linkFor);
  const hackMap = new Map();
  for (const p of projects) {
    if (!hackMap.has(p.hackathonKey))
      hackMap.set(p.hackathonKey, {
        platform,
        key: p.hackathonKey,
        title: p.hackathon,
        url: null,
        start: p.hackathonStart || null,
        end: p.hackathonEnd || p.date || null,
        themes: [],
        prizeUSD: 0,
        participants: 0,
        online: true,
        submitted: true,
        won: false,
      });
    if (p.won) hackMap.get(p.hackathonKey).won = true;
  }
  // Hackathons the person joined without a project, when the page lists them.
  for (const h of extractHackathons(blobs, platform)) {
    if ([...hackMap.values()].some((x) => x.title.toLowerCase() === h.title.toLowerCase())) continue;
    if (h.raw?.participation || h.raw?.registered || h.raw?.applied || h.raw?.status)
      hackMap.set(h.key, { platform, key: h.key, title: h.title, url: null, start: h.start, end: h.end, themes: [], prizeUSD: 0, participants: 0, online: true, submitted: false, won: false });
  }
  const avatar = $('img[alt*="avatar" i]').first().attr('src') || null;
  const st = statsFromText(text);
  return {
    platform,
    username,
    profileUrl,
    name,
    avatar,
    allTime: {
      hackathons: st.hackathons ?? hackMap.size,
      projects: st.projects ?? projects.length,
      wins: st.wins ?? projects.filter((p) => p.won).length,
    },
    hackathons: [...hackMap.values()],
    projects: projects.map(({ hackathonObj, hackathonStart, hackathonEnd, ...p }) => p),
    partial: projects.length === 0,
  };
}

export async function fetchDevfolio(username) {
  const profileUrl = `https://devfolio.co/@${encodeURIComponent(username)}`;
  const html = await getText(profileUrl);
  let blobs = embeddedJSON(html);
  try {
    const projHtml = await getText(`${profileUrl}/projects`);
    blobs = blobs.concat(embeddedJSON(projHtml));
  } catch {}
  if (!/<h1/i.test(html)) throw new SourceError('not_found', 'Profile not found');
  return finish('devfolio', username, profileUrl, html, blobs, (o) => (o.slug ? `https://devfolio.co/projects/${o.slug}` : null));
}

export async function fetchLablab(username) {
  const profileUrl = `https://lablab.ai/u/@${encodeURIComponent(username)}`;
  const html = await getText(profileUrl);
  const blobs = embeddedJSON(html);
  return finish('lablab', username, profileUrl, html, blobs, (o) =>
    o.slug && (o.hackathon?.slug || o.event?.slug) ? `https://lablab.ai/event/${o.hackathon?.slug || o.event?.slug}/${o.teamSlug || o.team?.slug || ''}/${o.slug}`.replace(/\/+(?=[^/]*$)/, '/') : null
  );
}

export async function fetchDorahacks(username) {
  const profileUrl = `https://dorahacks.io/hacker/${encodeURIComponent(username)}`;
  const html = await getText(profileUrl);
  const blobs = embeddedJSON(html);
  return finish('dorahacks', username, profileUrl, html, blobs, (o) => (o.id && o.name ? `https://dorahacks.io/buidl/${o.id}` : null));
}
