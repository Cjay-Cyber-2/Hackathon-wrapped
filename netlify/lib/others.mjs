import * as cheerio from 'cheerio';
import { getText, getJSON, cleanText, SourceError, pool, toISO } from './util.mjs';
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

// Devfolio pages carry their data as a React Query cache inside __NEXT_DATA__.
function dfQueries(html) {
  for (const b of embeddedJSON(html)) {
    const q = b?.props?.pageProps?.dehydratedState?.queries;
    if (Array.isArray(q)) return q;
  }
  return [];
}
const dfQuery = (qs, name) => qs.find((q) => Array.isArray(q.queryKey) && q.queryKey[0] === name)?.state?.data;

export async function fetchDevfolio(username) {
  const profileUrl = `https://devfolio.co/@${encodeURIComponent(username)}`;
  const html = await getText(profileUrl);
  const qs = dfQueries(html);
  const user = dfQuery(qs, 'userPublicProfile')?.users?.[0];
  if (!user) throw new SourceError('not_found', 'Profile not found');
  const stats = dfQuery(qs, 'userDevfolioStats') || {};
  const me = String(user.username || username).toLowerCase();
  const name = cleanText([user.first_name, user.last_name].filter(Boolean).join(' ')) || username;
  // Every public project, newest first: the same list the profile's Projects tab shows to anyone.
  const listed = [];
  for (let page = 1; page <= 5; page++) {
    let res;
    try {
      res = await getJSON(`https://api.devfolio.co/api/users/${encodeURIComponent(user.username || username)}/publicProjects?page=${page}&limit=20`);
    } catch {
      break;
    }
    for (const r of res?.result || []) if (r?.project?.slug) listed.push(r);
    if (!res?.pages || page >= res.pages) break;
  }
  // Fall back to the pinned "Top projects" if the list could not be read.
  const slugs = listed.length
    ? listed.map((r) => r.project.slug)
    : [...new Set((user.public_profile_projects || []).map((x) => x?.project?.slug).filter(Boolean))];
  const fromList = new Map(listed.map((r) => [r.project.slug, r]));

  // Project pages add the tech used and the teammates. Read the newest ones.
  const details = await pool(slugs.slice(0, 24), 4, async (slug) => {
    const row = fromList.get(slug);
    let page = null;
    try {
      page = dfQuery(dfQueries(await getText(`https://devfolio.co/projects/${encodeURIComponent(slug)}`)), 'publishedProject');
    } catch {}
    if (!page && !row) return null;
    const p = row?.project || {};
    return {
      slug,
      name: page?.name || p.name,
      tagline: page?.tagline || p.tagline,
      createdAt: row?.created_at || page?.createdAt,
      hackathon: p.hackathon || page?.hackathon,
      prizes: (p.prizes_won?.length ? p.prizes_won : page?.prizes) || [],
      hashtags: page?.hashtags || [],
      builders: page?.builders || [],
      sideProject: row ? !row.is_hackathon_project : false,
    };
  });

  const hackMap = new Map();
  const projects = [];
  for (const d of details.filter(Boolean)) {
    if (d.sideProject) continue;
    const h = d.hackathon;
    const key = h?.slug ? `devfolio:${h.slug}` : null;
    const prizes = (d.prizes || []).map((p) => { const n = cleanText(p?.name || p?.title || ''); return n && p?.amount ? `${n} ($${Number(p.amount).toLocaleString('en-US')})` : n; }).filter(Boolean);
    const won = (d.prizes || []).length > 0;
    const date = toISO(d.createdAt) || null;
    if (key) {
      if (!hackMap.has(key))
        hackMap.set(key, {
          platform: 'devfolio',
          key,
          title: cleanText(h.name) || h.slug,
          url: `https://${h.slug}.devfolio.co/`,
          start: null,
          end: date,
          themes: [],
          prizeUSD: 0,
          participants: 0,
          online: true,
          submitted: true,
          won: false,
        });
      if (won) hackMap.get(key).won = true;
    }
    projects.push({
      platform: 'devfolio',
      title: cleanText(d.name) || d.slug,
      tagline: cleanText(d.tagline || ''),
      url: `https://devfolio.co/projects/${d.slug}`,
      tech: [...new Set((d.hashtags || []).map((t) => cleanText(t?.name || '').toLowerCase()).filter(Boolean))],
      hackathon: key ? hackMap.get(key).title : null,
      hackathonKey: key,
      date,
      won,
      prizes,
      teammates: (d.builders || [])
        .filter((b) => String(b?.username || '').toLowerCase() !== me)
        .map((b) => cleanText([b.firstName, b.lastName].filter(Boolean).join(' ')) || b.username)
        .filter(Boolean),
    });
  }

  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    platform: 'devfolio',
    username,
    profileUrl,
    name,
    avatar: user.profile_image || null,
    allTime: {
      hackathons: num(stats.hackathons_attended) ?? hackMap.size,
      projects: num(stats.projects_built) ?? projects.length,
      wins: num(stats.prizes_won) ?? projects.filter((p) => p.won).length,
    },
    skills: (user.skills || []).map((x) => x?.skill?.name).filter(Boolean),
    hackathons: [...hackMap.values()],
    projects,
    // Hackathons joined without a project are not public on Devfolio, so only built projects are counted.
    partial: !listed.length || slugs.length > 24,
  };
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
