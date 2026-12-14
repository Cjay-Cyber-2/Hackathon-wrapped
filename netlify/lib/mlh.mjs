// MLH has no public hacker profiles. We read MLH's public season event lists and
// flag which of your hackathons were MLH member events.
import * as cheerio from 'cheerio';
import { getText, cleanText } from './util.mjs';

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/\b(20\d\d|hackathon|hacks?|the|mlh)\b/g, '')
    .replace(/[^a-z0-9]+/g, '');

export async function mlhEventNames(year) {
  const seasons = [year, year + 1];
  const names = new Set();
  await Promise.all(
    seasons.map(async (s) => {
      try {
        const html = await getText(`https://mlh.io/seasons/${s}/events`, { timeout: 8000 });
        const $ = cheerio.load(html);
        $('.event-name, h3').each((_, el) => {
          const n = norm(cleanText($(el).text()));
          if (n.length >= 4) names.add(n);
        });
      } catch {}
    })
  );
  return names;
}

export function isMlh(title, names) {
  const n = norm(title);
  return n.length >= 4 && names.has(n);
}
