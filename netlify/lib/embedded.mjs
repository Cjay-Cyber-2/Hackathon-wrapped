// Pull structured data out of server-rendered pages (Next.js pages + app router, Nuxt, JSON scripts).
import { nextData, collect, toISO, cleanText } from './util.mjs';

export function embeddedJSON(html) {
  const blobs = [];
  const nd = nextData(html);
  if (nd) blobs.push(nd);
  for (const m of html.matchAll(/<script[^>]*type="application\/(?:ld\+)?json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      blobs.push(JSON.parse(m[1]));
    } catch {}
  }
  // Next.js app router flight data: self.__next_f.push([1,"..."])
  let flight = '';
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try {
      flight += JSON.parse(`"${m[1]}"`);
    } catch {}
  }
  if (flight) {
    for (const line of flight.split('\n')) {
      const i = line.indexOf(':');
      if (i < 1) continue;
      const body = line.slice(i + 1);
      if (!/^[\[{]/.test(body)) continue;
      try {
        blobs.push(JSON.parse(body));
      } catch {}
    }
  }
  // Nuxt
  const nuxt = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (nuxt) {
    try {
      blobs.push(JSON.parse(nuxt[1]));
    } catch {}
  }
  return blobs;
}

const HACK_KEYS = ['hackathon', 'event', 'competition', 'hackathonDetails', 'hackathon_details'];
const NAME = (o) => (typeof o?.name === 'string' && o.name) || (typeof o?.title === 'string' && o.title) || null;
const DATE_KEYS_END = ['ends_at', 'endsAt', 'end_date', 'endDate', 'end_time', 'endTime', 'end', 'submission_ends_at', 'submissionEndsAt', 'endAt'];
const DATE_KEYS_START = ['starts_at', 'startsAt', 'start_date', 'startDate', 'start_time', 'startTime', 'start', 'startAt'];

function pickDate(o, keys) {
  for (const k of keys) if (o && o[k] != null) {
    const d = toISO(o[k]);
    if (d) return d;
  }
  return null;
}

function prizeInfo(o) {
  const out = [];
  const visit = (v, key, depth) => {
    if (depth > 3 || v == null) return;
    if (/prize|winner|award|rank/i.test(key)) {
      if (v === true) out.push(key);
      else if (typeof v === 'string' && v.trim() && !/^(false|null|none|0)$/i.test(v)) out.push(v);
      else if (typeof v === 'number' && v > 0 && /rank/i.test(key) && v <= 3) out.push(`#${v}`);
      else if (Array.isArray(v)) v.forEach((x) => (typeof x === 'object' ? out.push(NAME(x) || NAME(x?.prize) || 'Prize') : x && out.push(String(x))));
      else if (typeof v === 'object' && NAME(v)) out.push(NAME(v));
    } else if (typeof v === 'object' && !Array.isArray(v) && depth < 2 && !HACK_KEYS.includes(key)) {
      for (const k in v) visit(v[k], k, depth + 1);
    }
  };
  for (const k in o) visit(o[k], k, 0);
  return [...new Set(out.map((s) => cleanText(s)).filter((s) => s && s.length < 120))];
}

function techOf(o) {
  const out = [];
  for (const k of ['tech', 'techs', 'technologies', 'stack', 'tags', 'skills', 'built_with', 'builtWith', 'platforms', 'tracks']) {
    const v = o[k];
    if (Array.isArray(v))
      v.forEach((x) => {
        const n = typeof x === 'string' ? x : NAME(x) || x?.label || x?.tech?.name;
        if (n && n.length < 40) out.push(n.toLowerCase());
      });
  }
  return [...new Set(out)];
}

// Generic: find project-like objects that point to a hackathon.
export function extractProjects(blobs, platform, linkFor) {
  const seen = new Map();
  for (const b of blobs) {
    const objs = collect(b, (o) => NAME(o) && HACK_KEYS.some((k) => o[k] && (typeof o[k] === 'object' ? NAME(o[k]) : typeof o[k] === 'string')));
    for (const o of objs) {
      const hk = HACK_KEYS.map((k) => o[k]).find(Boolean);
      const hName = typeof hk === 'string' ? hk : NAME(hk);
      if (!hName || hName === NAME(o)) continue;
      const key = (o.slug || o.uuid || o.id || NAME(o)) + '|' + hName;
      if (seen.has(key)) continue;
      const hObj = typeof hk === 'object' ? hk : {};
      seen.set(key, {
        platform,
        title: cleanText(NAME(o)),
        tagline: cleanText(o.tagline || o.short_description || o.shortDescription || o.subtitle || o.oneLiner || o.description || '').slice(0, 180),
        url: linkFor?.(o) || null,
        tech: techOf(o),
        hackathon: cleanText(hName),
        hackathonKey: `${platform}:${(hObj.slug || hObj.id || hName).toString().toLowerCase()}`,
        hackathonStart: pickDate(hObj, DATE_KEYS_START),
        hackathonEnd: pickDate(hObj, DATE_KEYS_END),
        date: pickDate(hObj, DATE_KEYS_END) || pickDate(o, ['submitted_at', 'submittedAt', 'created_at', 'createdAt', 'updated_at', 'updatedAt']),
        prizes: prizeInfo(o),
        teammates: [],
        hackathonObj: hObj,
      });
    }
  }
  return [...seen.values()].map((p) => ({ ...p, won: p.prizes.length > 0 }));
}

// Generic: find hackathon-like objects (name + dates) — for "joined" lists.
export function extractHackathons(blobs, platform) {
  const seen = new Map();
  for (const b of blobs) {
    const objs = collect(b, (o) => NAME(o) && pickDate(o, DATE_KEYS_END) && pickDate(o, DATE_KEYS_START));
    for (const o of objs) {
      const key = `${platform}:${(o.slug || o.id || NAME(o)).toString().toLowerCase()}`;
      if (!seen.has(key))
        seen.set(key, { key, title: cleanText(NAME(o)), start: pickDate(o, DATE_KEYS_START), end: pickDate(o, DATE_KEYS_END), raw: o });
    }
  }
  return [...seen.values()];
}

export function shapeSummary(v, depth = 0) {
  // Debug helper: describe JSON shape without dumping data.
  if (depth > 4) return '…';
  if (Array.isArray(v)) return v.length ? [shapeSummary(v[0], depth + 1), `x${v.length}`] : [];
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v).slice(0, 40)) o[k] = shapeSummary(v[k], depth + 1);
    return o;
  }
  return typeof v === 'string' ? `str(${v.slice(0, 30)})` : typeof v;
}
