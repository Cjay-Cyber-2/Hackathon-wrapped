// Shared helpers for reading public profile pages.
// An honest bot user agent. Sites that turn automated readers away are reported as unavailable, never worked around.
export const UA = 'HackUnwrapped/1.0 (+https://hack-unwrapped.netlify.app)';

export class SourceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // not_found | blocked | private | error
  }
}

export async function fetchWithTimeout(url, { timeout = 12000, headers = {}, ...opts } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    return await fetch(url, {
      redirect: 'follow',
      ...opts,
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        ...headers,
      },
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(t);
  }
}

export async function getText(url, opts) {
  let res;
  try {
    res = await fetchWithTimeout(url, opts);
  } catch (e) {
    throw new SourceError('error', `Could not reach ${new URL(url).host}`);
  }
  if (res.status === 404) throw new SourceError('not_found', 'Profile not found');
  if (res.status === 401 || res.status === 403 || res.status === 429)
    throw new SourceError('blocked', `${new URL(url).host} refused the request (${res.status})`);
  if (!res.ok) throw new SourceError('error', `${new URL(url).host} returned ${res.status}`);
  return res.text();
}

export async function getJSON(url, opts) {
  const text = await getText(url, {
    ...opts,
    headers: { Accept: 'application/json', ...(opts?.headers || {}) },
  });
  try {
    return JSON.parse(text);
  } catch {
    throw new SourceError('error', 'Unexpected response');
  }
}

// Run async fn over items with limited concurrency.
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      try {
        out[idx] = await fn(items[idx], idx);
      } catch (e) {
        out[idx] = undefined;
      }
    }
  });
  await Promise.all(workers);
  return out;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function monthIndex(name) {
  return MONTHS.indexOf(String(name).slice(0, 3).toLowerCase());
}

// Parse Devpost-style ranges: "Oct 22 - Dec 13, 2026", "Dec 20, 2025 - Jan 05, 2026", "Mar 03, 2026"
export function parseDateRange(str) {
  if (!str) return null;
  const s = String(str).replace(/\s+/g, ' ').trim();
  const parts = s.split(/\s[-–]\s/);
  const endStr = parts[parts.length - 1];
  const startStr = parts[0];
  const em = endStr.match(/([A-Za-z]{3,})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?/);
  const ey = (endStr.match(/(\d{4})/) || [])[1];
  if (!em || !ey) return null;
  const endMonth = monthIndex(em[1]);
  const endYear = Number(ey);
  const sm = startStr.match(/([A-Za-z]{3,})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?/);
  let startMonth = sm ? monthIndex(sm[1]) : endMonth;
  let startYear = sm && sm[3] ? Number(sm[3]) : endYear;
  if (!(sm && sm[3]) && startMonth > endMonth) startYear = endYear - 1;
  if (startMonth < 0) startMonth = endMonth;
  return {
    start: new Date(Date.UTC(startYear, startMonth, sm ? Number(sm[2]) : 1)).toISOString(),
    end: new Date(Date.UTC(endYear, endMonth, Number(em[2]))).toISOString(),
  };
}

export function yearOf(iso) {
  return iso ? new Date(iso).getUTCFullYear() : null;
}

export function cleanText(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

// Walk any JSON value and collect objects matching a predicate.
export function collect(root, pred, max = 2000) {
  const out = [];
  const seen = new Set();
  const stack = [root];
  while (stack.length && out.length < max) {
    const v = stack.pop();
    if (!v || typeof v !== 'object' || seen.has(v)) continue;
    seen.add(v);
    if (!Array.isArray(v) && pred(v)) out.push(v);
    for (const k in v) {
      const c = v[k];
      if (c && typeof c === 'object') stack.push(c);
    }
  }
  return out;
}

export function nextData(html) {
  const m = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

export function toISO(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    const ms = v < 1e12 ? v * 1000 : v;
    const d = new Date(ms);
    return isNaN(d) ? null : d.toISOString();
  }
  const d = new Date(v);
  return isNaN(d) ? null : d.toISOString();
}

export function moneyToUSD(text) {
  // "$46,000" -> 46000, "€1,000" -> ~1080, "₹50,000" -> ~600. Rough, for fun stats only.
  if (!text) return 0;
  const s = String(text).replace(/<[^>]+>/g, '');
  const m = s.match(/([$€£₹]|USD|EUR|INR|GBP)?\s*([\d,.]+)\s*(k|K)?/);
  if (!m) return 0;
  let n = Number(m[2].replace(/,/g, ''));
  if (!isFinite(n)) return 0;
  if (m[3]) n *= 1000;
  const cur = m[1] || '$';
  const rate = { '€': 1.08, EUR: 1.08, '£': 1.27, GBP: 1.27, '₹': 0.012, INR: 0.012 }[cur] || 1;
  return Math.round(n * rate);
}
