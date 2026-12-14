import { yearOf } from './util.mjs';
import { isMlh } from './mlh.mjs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const normTitle = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

const TECH_ALIASES = {
  'node.js': 'node.js', nodejs: 'node.js', node: 'node.js', 'react.js': 'react', reactjs: 'react', 'next.js': 'next.js', nextjs: 'next.js',
  js: 'javascript', ts: 'typescript', py: 'python', 'tailwindcss': 'tailwind', 'tailwind css': 'tailwind', 'open-ai': 'openai', 'openai-api': 'openai',
  'gemini-api': 'gemini', 'google-gemini': 'gemini', 'html5': 'html', 'css3': 'css', 'vue.js': 'vue', vuejs: 'vue', postgres: 'postgresql',
};
const normTech = (t) => {
  const k = String(t).trim().toLowerCase();
  return TECH_ALIASES[k] || k;
};

function hackYear(h) {
  return yearOf(h.end) ?? yearOf(h.start);
}

export function computeStats(sources, year, mlhNames) {
  const ok = sources.filter((s) => s.status === 'ok');
  // Merge hackathons across platforms (the same event can be listed twice).
  const merged = new Map();
  let undated = 0;
  for (const s of ok) {
    for (const h of s.hackathons) {
      const y = hackYear(h);
      if (y == null) {
        undated++;
        continue;
      }
      if (y !== year) continue;
      const k = normTitle(h.title);
      const prev = merged.get(k);
      if (prev) {
        prev.submitted ||= h.submitted;
        prev.won ||= h.won;
        prev.platforms = [...new Set([...prev.platforms, h.platform])];
      } else merged.set(k, { ...h, platforms: [h.platform] });
    }
  }
  const hackathons = [...merged.values()].sort((a, b) => String(a.end || a.start).localeCompare(String(b.end || b.start)));
  const projects = ok
    .flatMap((s) => s.projects)
    .filter((p) => {
      const y = yearOf(p.date);
      return y === year;
    });

  // Projects we know were submitted to a hackathon this year count as submissions.
  for (const p of projects) {
    if (!p.hackathon) continue;
    const h = merged.get(normTitle(p.hackathon));
    if (h) {
      h.submitted = true;
      if (p.won) h.won = true;
    }
  }

  const joined = hackathons.length;
  const submitted = hackathons.filter((h) => h.submitted).length;
  const won = hackathons.filter((h) => h.won);
  const prizes = projects.filter((p) => p.won).map((p) => ({ project: p.title, hackathon: p.hackathon, prizes: p.prizes.slice(0, 3) }));

  const months = Array(12).fill(0);
  for (const h of hackathons) {
    const d = h.end || h.start;
    if (d) months[new Date(d).getUTCMonth()]++;
  }
  const max = Math.max(...months);
  const busiest = max > 0 ? months.indexOf(max) : null;
  let streak = 0,
    run = 0;
  months.forEach((m) => {
    run = m ? run + 1 : 0;
    streak = Math.max(streak, run);
  });

  const techCount = new Map();
  for (const p of projects) for (const t of p.tech || []) techCount.set(normTech(t), (techCount.get(normTech(t)) || 0) + 1);
  let topTech = [...techCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, count]) => ({ name, count }));
  let techFromProfile = false;
  if (!topTech.length) {
    const skills = ok.flatMap((s) => s.skills || []);
    topTech = [...new Set(skills.map(normTech))].slice(0, 6).map((name) => ({ name, count: 0 }));
    techFromProfile = topTech.length > 0;
  }

  const themeCount = new Map();
  for (const h of hackathons) for (const t of h.themes || []) themeCount.set(t, (themeCount.get(t) || 0) + 1);
  const topThemes = [...themeCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count }));

  const teammates = new Map();
  let solo = 0;
  for (const p of projects) {
    if (!p.teammates?.length) solo++;
    for (const t of p.teammates || []) teammates.set(t, (teammates.get(t) || 0) + 1);
  }
  const topTeammates = [...teammates.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count }));

  const prizePoolUSD = hackathons.reduce((a, h) => a + (h.prizeUSD || 0), 0);
  const rivals = hackathons.reduce((a, h) => a + (h.participants || 0), 0);
  const biggest = hackathons.reduce((a, h) => ((h.participants || 0) > (a?.participants || 0) ? h : a), null);
  const online = hackathons.filter((h) => h.online !== false).length;
  const mlh = mlhNames ? hackathons.filter((h) => isMlh(h.title, mlhNames)).map((h) => h.title) : [];
  const ghosted = hackathons.filter((h) => !h.submitted).map((h) => h.title);

  const byPlatform = {};
  for (const h of hackathons) for (const p of h.platforms) byPlatform[p] = (byPlatform[p] || 0) + 1;

  const allTime = ok.reduce(
    (a, s) => ({
      hackathons: a.hackathons + (s.allTime?.hackathons || 0),
      projects: a.projects + (s.allTime?.projects || 0),
      wins: a.wins + (s.allTime?.wins || 0),
    }),
    { hackathons: 0, projects: 0, wins: 0 }
  );

  return {
    year,
    joined,
    submitted,
    shipRate: joined ? Math.round((submitted / joined) * 100) : 0,
    projectsCount: projects.length,
    winsCount: won.length,
    prizes,
    months,
    monthNames: MONTHS,
    busiestMonth: busiest == null ? null : MONTHS[busiest],
    busiestCount: max,
    activeMonths: months.filter(Boolean).length,
    streak,
    topTech,
    techFromProfile,
    topThemes,
    teammates: topTeammates,
    teammateCount: teammates.size,
    soloProjects: solo,
    prizePoolUSD,
    rivals,
    biggest: biggest ? { title: biggest.title, participants: biggest.participants } : null,
    online,
    inPerson: joined - online,
    mlh,
    ghosted,
    byPlatform,
    firstHackathon: hackathons[0]?.title || null,
    lastHackathon: hackathons[hackathons.length - 1]?.title || null,
    hackathons: hackathons.map((h) => ({
      title: h.title,
      url: h.url,
      end: h.end,
      platforms: h.platforms,
      submitted: h.submitted,
      won: h.won,
      participants: h.participants,
      prizeUSD: h.prizeUSD,
      themes: h.themes,
    })),
    projects: projects.map((p) => ({ title: p.title, tagline: p.tagline, url: p.url, hackathon: p.hackathon, won: p.won, prizes: p.prizes, tech: (p.tech || []).slice(0, 8), platform: p.platform })),
    undated,
    allTime,
    archetype: archetypeFor({ joined, submitted, wins: won.length, projects: projects.length, solo, teammates: teammates.size }),
  };
}

// Deterministic archetype, so the badge is grounded in numbers. AI adds the words.
export function archetypeFor({ joined, submitted, wins, projects, solo, teammates }) {
  if (joined === 0 && projects === 0) return { id: 'fresh', name: 'The Blank Canvas' };
  const rate = joined ? submitted / joined : 1;
  if (wins >= 3) return { id: 'closer', name: 'The Closer' };
  if (wins >= 1 && rate >= 0.6) return { id: 'sharpshooter', name: 'The Sharpshooter' };
  if (joined >= 8 && rate < 0.35) return { id: 'collector', name: 'The Registration Collector' };
  if (rate >= 0.8 && joined >= 3) return { id: 'finisher', name: 'The Finisher' };
  if (teammates >= 4) return { id: 'captain', name: 'The Squad Captain' };
  if (solo >= 2 && teammates === 0) return { id: 'lone', name: 'The Lone Wolf' };
  if (joined >= 5) return { id: 'marathoner', name: 'The Marathoner' };
  if (rate < 0.5) return { id: 'dreamer', name: 'The Dreamer' };
  return { id: 'builder', name: 'The Steady Builder' };
}
