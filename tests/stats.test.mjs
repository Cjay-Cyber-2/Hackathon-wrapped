import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStats } from '../netlify/lib/stats.mjs';
import { parseDateRange, moneyToUSD } from '../netlify/lib/util.mjs';
import { routeLinks } from '../netlify/lib/sources.mjs';

const src = (platform, hackathons, projects) => ({ platform, status: 'ok', name: 'Ada', hackathons, projects, allTime: { hackathons: hackathons.length, projects: projects.length, wins: 0 } });
const H = (title, range, extra = {}) => ({ platform: 'devpost', key: title, title, ...parseDateRange(range), participants: 100, prizeUSD: 1000, themes: ['AI'], online: true, submitted: false, won: false, ...extra });

test('year filter, merge across platforms, ship rate', () => {
  const s = computeStats(
    [
      src('devpost', [H('Alpha Hack', 'Jan 2 - Jan 20, 2026', { submitted: true }), H('Beta Jam', 'Mar 1 - Mar 3, 2026'), H('Old Hack', 'Jan 1 - Jan 9, 2025')], [
        { platform: 'devpost', title: 'Proj', tech: ['React', 'reactjs', 'python'], hackathon: 'Alpha Hack', date: '2026-01-20T00:00:00Z', won: true, prizes: ['1st'], teammates: ['Bob'] },
      ]),
      src('devfolio', [{ ...H('alpha hack', 'Jan 2 - Jan 20, 2026'), platform: 'devfolio' }], []),
    ],
    2026,
    new Set()
  );
  assert.equal(s.joined, 2);
  assert.equal(s.submitted, 1);
  assert.equal(s.shipRate, 50);
  assert.equal(s.winsCount, 1);
  assert.equal(s.topTech[0].name, 'react');
  assert.equal(s.topTech[0].count, 2);
  assert.deepEqual(s.hackathons[0].platforms.sort(), ['devfolio', 'devpost']);
  assert.equal(s.busiestMonth, 'Jan');
  assert.equal(s.teammateCount, 1);
  assert.deepEqual(s.ghosted, ['Beta Jam']);
});

test('empty year', () => {
  const s = computeStats([src('devpost', [], [])], 2026, new Set());
  assert.equal(s.joined, 0);
  assert.equal(s.archetype.id, 'fresh');
});

test('helpers', () => {
  assert.equal(moneyToUSD('$46,000'), 46000);
  assert.equal(moneyToUSD('€1,000'), 1080);
  assert.deepEqual(routeLinks('https://devpost.com/abc, devfolio.co/@xyz lablab.ai/u/@q'), { devpost: 'abc', devfolio: 'xyz', lablab: 'q' });
});
