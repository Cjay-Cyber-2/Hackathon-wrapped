import * as cheerio from 'cheerio';
import { getText, getJSON, pool, parseDateRange, cleanText, moneyToUSD, SourceError } from './util.mjs';

export function parseDevpostUser(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  const m = s.match(/devpost\.com\/(?!software\b|hackathons\b|api\b)([A-Za-z0-9_.-]+)/i);
  if (m) return m[1];
  if (/^@?[A-Za-z0-9_.-]{1,60}$/.test(s)) return s.replace(/^@/, '');
  return null;
}

function hostOf(url) {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return '';
  }
}

async function readProfile(username, get) {
  const html = await get(`https://devpost.com/${encodeURIComponent(username)}`);
  const $ = cheerio.load(html);
  const h1 = cleanText($('h1').first().text());
  const nameMatch = h1.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  const name = nameMatch ? nameMatch[1] : h1 || username;
  if (!h1) throw new SourceError('not_found', 'Profile not found');
  const avatar = $('img[alt$="avatar"]').first().attr('src') || null;
  const counts = {};
  $('a').each((_, a) => {
    const t = cleanText($(a).text());
    const m = t.match(/^(\d[\d,]*)\s+(Projects?|Hackathons?|Achievements?|Followers?|Likes?)$/i);
    if (m) counts[m[2].toLowerCase().replace(/s$/, '')] = Number(m[1].replace(/,/g, ''));
  });
  const skills = [];
  $('a[href*="/software/built-with/"]').each((_, a) => skills.push(cleanText($(a).text())));
  return { name, avatar, counts, skills: [...new Set(skills)].slice(0, 20), $first: $ };
}

function readProjectTiles($) {
  const out = [];
  $('a[href*="devpost.com/software/"]').each((_, a) => {
    const href = ($(a).attr('href') || '').split('?')[0];
    if (/\/software\/(built-with|search)/.test(href)) return;
    const title = cleanText($(a).find('h5').first().text());
    if (!title) return;
    const tagline = cleanText($(a).find('p').first().text());
    const won = $(a).find('img[alt="Winner"], .winner').length > 0 || /\bWinner\b/.test($(a).text());
    const members = [];
    $(a)
      .find('img[alt]')
      .each((_, img) => {
        const alt = cleanText($(img).attr('alt'));
        if (alt && alt !== title && alt !== 'Winner') members.push(alt);
      });
    out.push({ url: href, title, tagline, won, members: [...new Set(members)] });
  });
  return out;
}

async function readAllProjects(username, first$, get) {
  const seen = new Map();
  for (const p of readProjectTiles(first$)) seen.set(p.url, p);
  for (let page = 2; page <= 6 && seen.size >= (page - 1) * 24 - 4; page++) {
    let html;
    try {
      html = await get(`https://devpost.com/${encodeURIComponent(username)}?page=${page}`);
    } catch {
      break;
    }
    const before = seen.size;
    for (const p of readProjectTiles(cheerio.load(html))) if (!seen.has(p.url)) seen.set(p.url, p);
    if (seen.size === before) break;
  }
  return [...seen.values()];
}

function readChallengeTiles($) {
  const out = [];
  $('a[href*=".devpost.com"]').each((_, a) => {
    const href = $(a).attr('href') || '';
    const host = hostOf(href);
    if (!host.endsWith('.devpost.com') || ['help.devpost.com', 'info.devpost.com', 'secure.devpost.com'].includes(host)) return;
    const title = cleanText($(a).find('h2, h3').first().text());
    if (!title) return;
    const text = cleanText($(a).text());
    const prize = (text.match(/([$€£₹][\d,.]+k?|[\d,.]+\s?(?:USD|EUR|INR))\s+in prizes/i) || [])[1] || null;
    const participants = Number(((text.match(/([\d,]+)\s+participants/i) || [])[1] || '0').replace(/,/g, ''));
    out.push({
      url: `https://${host}/`,
      host,
      title,
      prizeText: prize,
      participants,
      online: /\bOnline\b/.test(text),
      draft: /Draft submission/i.test(text),
    });
  });
  return out;
}

async function readAllChallenges(username, get) {
  const seen = new Map();
  for (let page = 1; page <= 6; page++) {
    let html;
    try {
      html = await get(`https://devpost.com/${encodeURIComponent(username)}/challenges${page > 1 ? `?page=${page}` : ''}`);
    } catch (e) {
      if (page === 1) throw e;
      break;
    }
    const before = seen.size;
    for (const c of readChallengeTiles(cheerio.load(html))) if (!seen.has(c.host)) seen.set(c.host, c);
    if (seen.size === before || seen.size < page * 20) break;
  }
  return [...seen.values()];
}

// Look a hackathon up in Devpost's public hackathon search to get its dates and themes.
async function lookupHackathon(title, host) {
  const q = title.replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  for (const query of [q, q.split(' ').slice(0, 4).join(' ')]) {
    let data;
    try {
      data = await getJSON(`https://devpost.com/api/hackathons?search=${encodeURIComponent(query)}&per_page=24`, {
        timeout: 8000,
      });
    } catch {
      continue;
    }
    const hit = (data.hackathons || []).find((h) => hostOf(h.url) === host);
    if (hit) return hit;
  }
  return null;
}

async function readProjectPage(url, get) {
  const html = await get(url, { timeout: 9000 });
  const $ = cheerio.load(html);
  const tech = [];
  $('#built-with .cp-tag, #built-with li').each((_, el) => tech.push(cleanText($(el).text()).toLowerCase()));
  if (!tech.length) $('a[href*="/software/built-with/"]').each((_, a) => tech.push(cleanText($(a).text()).toLowerCase()));
  const submissions = [];
  const scope = $('#submissions').length ? $('#submissions') : $('body');
  scope.find('a[href*=".devpost.com"]').each((_, a) => {
    const host = hostOf($(a).attr('href'));
    if (!host.endsWith('.devpost.com') || ['help.devpost.com', 'info.devpost.com', 'secure.devpost.com'].includes(host)) return;
    const title = cleanText($(a).text());
    if (!title || submissions.some((s) => s.host === host)) return;
    const block = $(a).closest('li, .software-list-content, div');
    const prizes = [];
    block.find('li, .winner').each((_, li) => {
      const t = cleanText($(li).text());
      if (/winner/i.test(t)) prizes.push(t.replace(/^winner\s*/i, '').trim() || 'Winner');
    });
    submissions.push({ host, title, prizes: [...new Set(prizes)] });
  });
  const times = [];
  $('time[datetime]').each((_, t) => times.push($(t).attr('datetime')));
  return { tech: [...new Set(tech.filter(Boolean))], submissions, firstTime: times.sort()[0] || null };
}

// Pages a visitor's own browser read on devpost.com and handed to us (Devpost turns servers away).
// Keys are normalised so "https://devpost.com/x?page=2" and "/x?page=2" match.
export function pageGetter(pages) {
  const norm = (u) => {
    try {
      const x = new URL(u, 'https://devpost.com');
      return (x.host + x.pathname.replace(/\/$/, '') + x.search).toLowerCase();
    } catch {
      return '';
    }
  };
  const map = new Map();
  for (const [u, html] of Object.entries(pages || {})) if (typeof html === 'string') map.set(norm(u), html);
  return async (u) => {
    const html = map.get(norm(u));
    if (html == null) throw new SourceError('not_found', 'Page not supplied');
    return html;
  };
}

export async function fetchDevpost(username, { pages } = {}) {
  const get = pages ? pageGetter(pages) : getText;
  const profile = await readProfile(username, get);
  const [tiles, challenges] = await Promise.all([
    readAllProjects(username, profile.$first, get),
    readAllChallenges(username, get).catch(() => []),
  ]);

  // Project pages: tech + which hackathon + prizes.
  const details = await pool(tiles.slice(0, 40), 6, (p) => readProjectPage(p.url, get).catch(() => null));

  // Hackathons: from the challenges tab, plus any hackathon a project was submitted to.
  const hackMap = new Map(challenges.map((c) => [c.host, { ...c }]));
  details.forEach((d) => {
    for (const s of d?.submissions || []) {
      if (!hackMap.has(s.host)) hackMap.set(s.host, { url: `https://${s.host}/`, host: s.host, title: s.title, participants: 0 });
    }
  });
  const hacks = [...hackMap.values()].slice(0, 60);
  const looked = await pool(hacks, 6, (h) => lookupHackathon(h.title, h.host));
  hacks.forEach((h, i) => {
    const info = looked[i];
    if (info) {
      const r = parseDateRange(info.submission_period_dates);
      h.start = r?.start || null;
      h.end = r?.end || null;
      h.themes = (info.themes || []).map((t) => t.name);
      h.prizeText = h.prizeText || cleanText(String(info.prize_amount || '').replace(/<[^>]+>/g, ''));
      h.participants = h.participants || info.registrations_count || 0;
      h.online = info.displayed_location?.location === 'Online';
      h.location = info.displayed_location?.location || null;
      h.organizer = info.organization_name || null;
      h.thumbnail = info.thumbnail_url ? (info.thumbnail_url.startsWith('//') ? 'https:' + info.thumbnail_url : info.thumbnail_url) : null;
    }
    h.prizeUSD = moneyToUSD(h.prizeText);
  });

  const projects = tiles.map((t, i) => {
    const d = details[i] || { tech: [], submissions: [] };
    d.submissions ||= [];
    const sub = d.submissions[0];
    const hk = sub ? hackMap.get(sub.host) : null;
    const prizes = d.submissions.flatMap((s) => s.prizes);
    return {
      platform: 'devpost',
      title: t.title,
      tagline: t.tagline,
      url: t.url,
      tech: d.tech,
      hackathon: hk?.title || sub?.title || null,
      hackathonKey: sub ? `devpost:${sub.host}` : null,
      date: hk?.end || d.firstTime || null,
      won: t.won || prizes.length > 0,
      prizes,
      teammates: t.members.filter((m) => m.toLowerCase() !== profile.name.toLowerCase()),
    };
  });

  const submittedHosts = new Set(details.flatMap((d) => (d?.submissions || []).map((s) => s.host)));
  const wonHosts = new Set(
    details.flatMap((d, i) =>
      (d?.submissions || []).filter((s) => s.prizes.length || (tiles[i].won && d.submissions.length === 1)).map((s) => s.host)
    )
  );

  const hackathons = hacks.map((h) => ({
    platform: 'devpost',
    key: `devpost:${h.host}`,
    title: h.title,
    url: h.url,
    start: h.start || null,
    end: h.end || null,
    themes: h.themes || [],
    prizeUSD: h.prizeUSD || 0,
    prizeText: h.prizeText || null,
    participants: h.participants || 0,
    online: h.online ?? true,
    location: h.location || null,
    organizer: h.organizer || null,
    submitted: submittedHosts.has(h.host),
    won: wonHosts.has(h.host),
  }));

  return {
    platform: 'devpost',
    username,
    profileUrl: `https://devpost.com/${username}`,
    name: profile.name,
    avatar: profile.avatar,
    allTime: {
      hackathons: profile.counts.hackathon ?? hackathons.length,
      projects: profile.counts.project ?? projects.length,
      wins: projects.filter((p) => p.won).length,
    },
    skills: profile.skills,
    hackathons,
    projects,
  };
}
