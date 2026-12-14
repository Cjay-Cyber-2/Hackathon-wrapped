// Hack Unwrapped front end: form → streamed wrap → story → shareable summary.
import { soundtrack } from './music.js';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const money = (n) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${fmt(n)}`);
const PLATFORM_LABEL = { devpost: 'Devpost', devfolio: 'Devfolio', lablab: 'lablab.ai', dorahacks: 'DoraHacks' };
const FORM_FIELDS = ['devfolio'];

// Public profiles used for the "watch someone else's year" chips.
const EXAMPLES = [];

let state = { year: 2026, wrap: null };

function show(id) {
  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  window.scrollTo(0, 0);
}
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------------- Landing ---------------- */
$$('.seg-btn').forEach((b) =>
  b.addEventListener('click', () => {
    $$('.seg-btn').forEach((x) => {
      x.classList.toggle('active', x === b);
      x.setAttribute('aria-checked', x === b);
    });
    state.year = Number(b.dataset.year);
    localStorage.setItem('hu-pending', JSON.stringify({ devfolio: $('#devfolio').value.trim(), year: state.year }));
  })
);

// Pasting a link into any box routes it to the right platform.
$$('#form input').forEach((inp) =>
  inp.addEventListener('paste', (e) => {
    const text = (e.clipboardData || window.clipboardData).getData('text');
    const map = { devpost: /devpost\.com/i, devfolio: /devfolio\.co/i, lablab: /lablab\.ai/i, dorahacks: /dorahacks\.io/i };
    for (const [k, re] of Object.entries(map)) {
      if (k === 'devpost' && re.test(text)) {
        e.preventDefault();
        toast('Devpost uses the bookmark above, since Devpost turns servers away');
        return;
      }
      if (re.test(text) && k !== inp.id && $('#' + k)) {
        e.preventDefault();
        $('#' + k).value = text.trim();
        $('#' + k).focus();
        toast(`Moved that to ${PLATFORM_LABEL[k]}`);
        return;
      }
    }
  })
);

$('#form').addEventListener('submit', (e) => {
  soundtrack.init();
  e.preventDefault();
  const body = { year: state.year };
  for (const k of FORM_FIELDS) {
    const v = $('#' + k).value.trim();
    if (v) body[k] = v;
  }
  if (Object.keys(body).length === 1) {
    $('#form-error').textContent = 'Add your Devfolio, or use the Devpost bookmark above.';
    return;
  }
  $('#form-error').textContent = '';
  run(body);
});

function renderExamples() {
  const box = $('#example-chips');
  if (!EXAMPLES.length) {
    box.parentElement.style.display = 'none';
    return;
  }
  box.innerHTML = EXAMPLES.map((x, i) => `<button class="chip" data-i="${i}">${esc(x.label)}</button>`).join('');
  $$('.chip', box).forEach((c) =>
    c.addEventListener('click', () => {
      const ex = EXAMPLES[Number(c.dataset.i)];
      if (ex.id) return openShared(ex.id, true);
      run({ year: ex.year || 2026, ...ex.profiles });
    })
  );
}

/* ---------------- Streaming run ---------------- */
async function run(body) {
  show('loading');
  $('#loading-title').textContent = `Unwrapping your ${body.year}…`;
  $('#loading-ai').textContent = '';
  const list = $('#loading-list');
  list.innerHTML = '';
  $('#go').disabled = true;
  let wrap = null;
  let errorMsg = null;
  try {
    const res = await fetch('/api/wrap', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok || !res.body) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || 'Could not start');
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        const ev = JSON.parse(line);
        if (ev.type === 'start') {
          list.innerHTML = ev.platforms
            .map((p) => `<li data-p="${p.platform}"><span class="spin"></span><span>Reading <strong>${esc(p.label)}</strong> · @${esc(p.username)}</span><span class="st">reading…</span></li>`)
            .join('');
        } else if (ev.type === 'source') {
          const li = $(`li[data-p="${ev.platform}"]`, list);
          if (li) {
            li.classList.add(ev.status === 'ok' ? 'ok' : 'bad');
            $('.st', li).textContent =
              ev.status === 'ok'
                ? `${ev.hackathons} hackathons · ${ev.projects} projects`
                : ev.status === 'not_found'
                ? 'profile not found'
                : ev.status === 'blocked'
                ? 'site refused us'
                : 'could not read';
          }
        } else if (ev.type === 'stats') {
          $('#loading-ai').textContent = 'Counting done. AI is writing your story…';
        } else if (ev.type === 'done') {
          wrap = ev.wrap;
        } else if (ev.type === 'error') {
          errorMsg = ev.error;
        }
      }
    }
  } catch (e) {
    errorMsg = e.message;
  }
  $('#go').disabled = false;
  if (!wrap || !wrap.sources.some((s) => s.status === 'ok')) {
    show('landing');
    const bad = wrap?.sources?.map((s) => `${s.label}: ${s.message || s.status}`).join(' · ');
    $('#form-error').textContent = errorMsg || bad || 'We could not read any of those profiles. Check the usernames and try again.';
    return;
  }
  state.wrap = wrap;
  if (wrap.id) history.pushState({}, '', `/w/${wrap.id}`);
  playStory();
}

/* ---------------- Devpost reader (runs on devpost.com, in the visitor's own browser) ---------------- */
// Devpost turns servers away, so this bookmark reads the visitor's own public profile pages
// in their browser and hands them to Hack Unwrapped. It reads nothing but devpost.com pages.
function devpostReader(APP) {
  const say = (msg, done) => {
    let el = document.getElementById('hu-reader');
    if (!el) {
      el = document.createElement('div');
      el.id = 'hu-reader';
      el.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:20px;transform:translateX(-50%);background:#0b0a12;color:#fff;font:600 15px/1.4 system-ui,sans-serif;padding:14px 18px;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.4);max-width:90vw;border:1px solid #7cf5d6';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    if (done) setTimeout(() => el.remove(), 6000);
  };
  if (!/(^|\.)devpost\.com$/.test(location.hostname)) return alert('Open your Devpost profile first (devpost.com/yourname), then click this bookmark again.');
  const m = location.pathname.match(/^\/([A-Za-z0-9_.-]+)/);
  const reserved = /^(software|hackathons|api|settings|users|portfolio|search|challenges|about|help|login|signup|teams)$/i;
  if (location.hostname !== 'devpost.com' || !m || reserved.test(m[1])) return alert('Open your own Devpost profile page (devpost.com/yourname), then click this bookmark again.');
  const user = m[1];
  const win = window.open(APP + '/?devpost=reading', 'hack-unwrapped');
  if (!win) return alert('Your browser blocked the new tab. Allow pop-ups for devpost.com and click the bookmark again.');
  const strip = (h) => h.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<svg[\s\S]*?<\/svg>/gi, '').replace(/<noscript[\s\S]*?<\/noscript>/gi, '').replace(/<!--[\s\S]*?-->/g, '').replace(/\s{2,}/g, ' ');
  const pages = {};
  const get = async (u) => {
    const r = await fetch(u, { credentials: 'same-origin' });
    if (!r.ok) throw new Error(String(r.status));
    const html = strip(await r.text());
    pages[u] = html;
    return new DOMParser().parseFromString(html, 'text/html');
  };
  const projectLinks = (doc) => [...doc.querySelectorAll('a[href*="devpost.com/software/"]')].map((a) => a.href.split('?')[0]).filter((h) => !/\/software\/(built-with|search)/.test(h));
  const hackLinks = (doc) => [...doc.querySelectorAll('a[href*=".devpost.com"]')].map((a) => a.hostname).filter((h) => !/^(help|info|secure)\./.test(h));
  (async () => {
    try {
      const base = location.origin + '/' + user;
      say('Hack Unwrapped: reading your Devpost profile…');
      const projects = new Set(projectLinks(await get(base)));
      for (let p = 2; p <= 6; p++) {
        const before = projects.size;
        projectLinks(await get(base + '?page=' + p)).forEach((x) => projects.add(x));
        if (projects.size === before) break;
      }
      say('Hack Unwrapped: reading your hackathons…');
      const hacks = new Set();
      for (let p = 1; p <= 6; p++) {
        const before = hacks.size;
        hackLinks(await get(base + '/challenges' + (p > 1 ? '?page=' + p : ''))).forEach((x) => hacks.add(x));
        if (hacks.size === before || hacks.size < p * 20) break;
      }
      const list = [...projects].slice(0, 30);
      let n = 0;
      for (let i = 0; i < list.length; i += 4) {
        await Promise.all(list.slice(i, i + 4).map((u) => get(u).catch(() => null).then(() => say(`Hack Unwrapped: reading your projects… ${++n}/${list.length}`))));
      }
      say('Hack Unwrapped: sending your pages to your wrap…');
      const send = () => win.postMessage({ type: 'hu-devpost', user, pages }, APP);
      let tries = 0;
      const onMsg = (e) => {
        if (e.origin !== APP || e.source !== win) return;
        if (e.data === 'hu-ready') send();
        if (e.data === 'hu-got') {
          clearInterval(t);
          removeEventListener('message', onMsg);
          say('Done. Your year is unwrapping in the other tab.', true);
        }
      };
      addEventListener('message', onMsg);
      const t = setInterval(() => {
        send();
        if (++tries > 60) {
          clearInterval(t);
          say('The Hack Unwrapped tab did not answer. Keep it open and click the bookmark again.', true);
        }
      }, 1000);
    } catch (err) {
      say('Hack Unwrapped could not read this profile (' + err.message + '). Is it public?', true);
    }
  })();
}

function setupDevpostBookmark() {
  const a = $('#dp-bookmark');
  if (!a) return;
  a.href = 'javascript:' + encodeURIComponent(`(${devpostReader.toString()})(${JSON.stringify(location.origin)})`);
  a.addEventListener('click', (e) => {
    e.preventDefault();
    toast('Drag this to your bookmarks bar, then click it on your Devpost profile');
  });
  // Keep what they typed here so it mixes in when Devpost pages arrive.
  $('#devfolio').addEventListener('input', () => localStorage.setItem('hu-pending', JSON.stringify({ devfolio: $('#devfolio').value.trim(), year: state.year })));
}

// This tab was opened by the Devpost bookmark: ask the Devpost tab for its pages.
function awaitDevpostPages() {
  if (new URLSearchParams(location.search).get('devpost') !== 'reading') return false;
  history.replaceState({}, '', '/');
  show('loading');
  $('#loading-title').textContent = 'Getting your Devpost pages…';
  $('#loading-list').innerHTML = '<li><span class="spin"></span><span>Waiting for the <strong>Devpost</strong> tab</span><span class="st">reading…</span></li>';
  $('#loading-ai').textContent = 'Keep both tabs open for a moment.';
  let got = false;
  const ping = setInterval(() => window.opener && window.opener.postMessage('hu-ready', 'https://devpost.com'), 700);
  setTimeout(() => {
    if (got) return;
    clearInterval(ping);
    show('landing');
    $('#form-error').textContent = 'The Devpost tab did not send anything. Open your Devpost profile and click the bookmark again.';
  }, 90000);
  addEventListener('message', (e) => {
    if (got || e.origin !== 'https://devpost.com' || e.source !== window.opener) return;
    const d = e.data;
    if (!d || d.type !== 'hu-devpost' || typeof d.user !== 'string' || !d.pages || typeof d.pages !== 'object') return;
    got = true;
    clearInterval(ping);
    e.source.postMessage('hu-got', 'https://devpost.com');
    let pending = {};
    try { pending = JSON.parse(localStorage.getItem('hu-pending') || '{}'); } catch {}
    const body = { year: [2025, 2026].includes(pending.year) ? pending.year : state.year, devpostUser: d.user, devpostPages: d.pages };
    if (pending.devfolio) body.devfolio = pending.devfolio;
    run(body);
  });
  return true;
}

/* ---------------- Shared links ---------------- */
async function openShared(id, autoplay = false) {
  show('shared');
  $('#shared-title').textContent = 'Loading…';
  try {
    const res = await fetch(`/api/wraps/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error();
    state.wrap = await res.json();
    if (autoplay) {
      history.pushState({}, '', `/w/${id}`);
      return playStory();
    }
    const w = state.wrap;
    $('#shared-title').textContent = `${w.name}'s ${w.year} in hackathons`;
    $('#shared-sub').textContent = w.ai?.headline || `${w.stats.joined} hackathons, ${w.stats.submitted} shipped.`;
    document.title = `${w.name}'s Hack Unwrapped ${w.year}`;
  } catch {
    $('#shared-title').textContent = 'That wrap could not be found.';
    $('#shared-sub').textContent = 'Make your own instead, it takes a few seconds.';
    $('#shared-play').style.display = 'none';
  }
}
$('#shared-play').addEventListener('click', () => (soundtrack.init(), playStory()));

/* ---------------- Story ---------------- */
function slidesFor(w) {
  const s = w.stats;
  const ai = w.ai && !w.ai.error ? w.ai : null;
  const first = (w.name || '').split(' ')[0] || w.name;
  const okSources = w.sources.filter((x) => x.status === 'ok').map((x) => x.label);
  const out = [];
  const initial = esc((w.name || '?').trim()[0]?.toUpperCase() || '?');

  out.push({
    theme: 't-ink',
    html: `${w.avatar ? `<img class="avatar" src="${esc(w.avatar)}" alt="" referrerpolicy="no-referrer" onerror="this.outerHTML='<div class=avatar>${initial}</div>'">` : `<div class="avatar">${initial}</div>`}
      <p class="s-kicker">Hack Unwrapped · ${s.year}</p>
      <h2 class="s-title">${esc(first)}, your year in hackathons is ready.</h2>
      <p class="s-text">${ai?.headline ? `“${esc(ai.headline)}”` : 'Let’s see what really happened.'}</p>
      <p class="s-small">Read from your public ${esc(okSources.join(', '))} profile${okSources.length > 1 ? 's' : ''}.</p>`,
  });

  if (s.joined === 0) {
    out.push({
      theme: 't-violet',
      html: `<p class="s-kicker">In ${s.year} you joined</p><p class="s-big" data-count="0">0</p><p class="s-text">hackathons on the profiles we could read.</p>
      <p class="s-small">${s.allTime.hackathons ? `All time you have ${fmt(s.allTime.hackathons)} hackathons on record, so this is a rest year, not a retirement.` : 'Every legend has a blank page first.'}</p>`,
    });
  } else {
    out.push({
      theme: 't-violet',
      html: `<p class="s-kicker">In ${s.year} you signed up for</p><p class="s-big" data-count="${s.joined}">0</p><p class="s-text">hackathon${s.joined === 1 ? '' : 's'}.</p>
      ${s.rivals ? `<p class="s-small">${fmt(s.rivals)} people registered for those same hackathons. You were one of them, every time.</p>` : ''}`,
    });
    const pct = s.shipRate;
    const C = 2 * Math.PI * 54;
    const verdict =
      pct >= 80 ? 'That is a finisher’s ratio.' : pct >= 50 ? 'More than half. Respect.' : pct > 0 ? 'The rest stayed as beautiful ideas.' : 'Signing up counts as cardio, right?';
    out.push({
      theme: 't-mint',
      html: `<p class="s-kicker">Joined vs shipped</p>
      <div class="ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="54" fill="none" stroke="rgba(0,0,0,.15)" stroke-width="12"/><circle cx="60" cy="60" r="54" fill="none" stroke="currentColor" stroke-width="12" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}" style="transition:stroke-dashoffset 1.4s cubic-bezier(.2,.8,.2,1) .3s" data-offset="${C * (1 - pct / 100)}"/></svg>
      <div class="lbl"><div><b>${pct}%</b><span>shipped</span></div></div></div>
      <h2 class="s-title">You submitted to ${s.submitted} of ${s.joined}.</h2>
      <p class="s-text">${verdict}</p>
      ${s.ghosted.length ? `<p class="s-small">The ones that got away: ${esc(s.ghosted.slice(0, 3).join(' · '))}${s.ghosted.length > 3 ? ` and ${s.ghosted.length - 3} more` : ''}.</p>` : ''}`,
    });
  }

  if (s.winsCount > 0) {
    const items = s.prizes.slice(0, 4).map((p) => `<li><span class="n">🏆</span><span>${esc(p.project)}${p.prizes[0] ? ` <small style="opacity:.75">· ${esc(p.prizes[0])}</small>` : ''}</span></li>`).join('');
    out.push({
      theme: 't-sun',
      burst: true,
      html: `<p class="s-kicker">Podium check</p><p class="s-big" data-count="${s.winsCount}">0</p><p class="s-text">hackathon${s.winsCount === 1 ? '' : 's'} where you took a prize.</p><ul class="s-list">${items}</ul>`,
    });
  } else if (s.joined > 0) {
    out.push({
      theme: 't-sun',
      html: `<p class="s-kicker">Podium check</p><h2 class="s-title">0 wins.<br/>Yet.</h2>
      <p class="s-text">${s.submitted ? `${s.submitted} submission${s.submitted === 1 ? '' : 's'} means ${s.submitted} rep${s.submitted === 1 ? '' : 's'}. Winners are just people who kept submitting.` : 'Step one is hitting submit. The podium is step two.'}</p>
      ${s.allTime.wins ? `<p class="s-small">All time you have ${s.allTime.wins} winning project${s.allTime.wins === 1 ? '' : 's'}. You know the way.</p>` : ''}`,
    });
  }

  if (s.prizePoolUSD > 0) {
    out.push({
      theme: 't-night',
      html: `<p class="s-kicker">You went after</p><p class="s-big" style="font-size:clamp(72px,22vw,150px)">${money(s.prizePoolUSD)}</p><p class="s-text">in combined prize pools.</p>
      ${s.biggest?.participants ? `<p class="s-small">Biggest crowd: ${esc(s.biggest.title)}, with ${fmt(s.biggest.participants)} registered hackers.</p>` : ''}`,
    });
  }

  if (s.busiestMonth) {
    const max = Math.max(...s.months, 1);
    const bars = s.months
      .map((m, i) => `<div class="${m === s.busiestCount && m > 0 ? 'hot' : ''}"><b style="height:${(m / max) * 100}%;animation-delay:${0.2 + i * 0.05}s"></b><span>${s.monthNames[i][0]}</span></div>`)
      .join('');
    out.push({
      theme: 't-pink',
      html: `<p class="s-kicker">Peak season</p><h2 class="s-title">${esc(s.busiestMonth)} was your month.</h2>
      <p class="s-text">${s.busiestCount} hackathon${s.busiestCount === 1 ? '' : 's'} wrapped up in ${esc(s.busiestMonth)}.</p>
      <div class="months">${bars}</div>
      <p class="s-small">Active in ${s.activeMonths} month${s.activeMonths === 1 ? '' : 's'}${s.streak > 1 ? `, with a ${s.streak}-month streak` : ''}.</p>`,
    });
  }

  if (s.topTech.length) {
    const top = s.topTech[0].count || 1;
    const items = s.topTech
      .slice(0, 5)
      .map((t, i) => `<li><span class="n">${i + 1}</span><span>${esc(t.name)}</span>${t.count ? `<span class="meter" style="width:${Math.max(12, (t.count / top) * 90)}px"></span>` : ''}</li>`)
      .join('');
    out.push({
      theme: 't-sky',
      html: `<p class="s-kicker">${s.techFromProfile ? 'Your listed skills' : 'Your most-used stack'}</p><h2 class="s-title">${esc(s.topTech[0].name)} carried you.</h2><ul class="s-list">${items}</ul>
      ${s.techFromProfile ? '<p class="s-small">Taken from your profile skills, since this year’s projects list no tech.</p>' : `<p class="s-small">Counted from the “built with” tags on ${s.projectsCount} project${s.projectsCount === 1 ? '' : 's'}.</p>`}`,
    });
  }

  if (ai?.genres?.length) {
    const g = ai.genres.slice(0, 4).map((x) => `<div><span>${esc(x.name)}</span><span>${Math.round(x.share)}%</span><i style="--w:${Math.max(4, Math.min(100, x.share))}%"></i></div>`).join('');
    out.push({ theme: 't-violet', html: `<p class="s-kicker">What you build</p><h2 class="s-title">Your build genres</h2><div class="genre">${g}</div>${ai.project_vibes ? `<p class="s-text">${esc(ai.project_vibes)}</p>` : ''}<p class="s-small">Genres inferred by AI from your hackathons and project taglines.</p>` });
  }

  if (s.projectsCount > 0) {
    if (s.teammateCount > 0) {
      const items = s.teammates.slice(0, 4).map((t) => `<li><span class="n">♥</span><span>${esc(t.name)}</span><small style="margin-left:auto;opacity:.7">${t.count} build${t.count === 1 ? '' : 's'}</small></li>`).join('');
      out.push({ theme: 't-mint', html: `<p class="s-kicker">Your squad</p><p class="s-big" data-count="${s.teammateCount}">0</p><p class="s-text">teammate${s.teammateCount === 1 ? '' : 's'} built with you.</p><ul class="s-list">${items}</ul>` });
    } else {
      out.push({ theme: 't-mint', html: `<p class="s-kicker">Your squad</p><h2 class="s-title">Team of one.</h2><p class="s-text">Every project this year was solo. Designer, developer, pitch deck, demo video: all you.</p>` });
    }
  }

  if (s.mlh?.length) {
    out.push({ theme: 't-red', html: `<p class="s-kicker">MLH events</p><p class="s-big" data-count="${s.mlh.length}">0</p><p class="s-text">of your hackathons were on MLH’s official season list.</p><ul class="s-list">${s.mlh.slice(0, 4).map((m) => `<li><span class="n">›</span>${esc(m)}</li>`).join('')}</ul>` });
  }

  out.push({
    theme: 't-night',
    html: `<p class="s-kicker">Your hacker archetype</p><h2 class="s-title">${esc(s.archetype.name)}</h2>
      ${ai?.archetype_blurb ? `<p class="s-text">${esc(ai.archetype_blurb)}</p>` : ''}
      ${ai?.superpower ? `<div class="tags"><span>⚡ ${esc(ai.superpower)}</span>${ai.kryptonite ? `<span>🪫 ${esc(ai.kryptonite)}</span>` : ''}</div>` : ''}`,
  });
  if (ai?.personality) out.push({ theme: 't-ink', html: `<p class="s-kicker">Your hacker personality</p><p class="quote">${esc(ai.personality)}</p>` });
  if (ai?.roast) out.push({ theme: 't-red', html: `<p class="s-kicker">And now, a gentle roast</p><p class="quote">“${esc(ai.roast)}”</p>` });
  if (ai?.prophecy) out.push({ theme: 't-sun', html: `<p class="s-kicker">${s.year + 1} prophecy</p><p class="quote">${esc(ai.prophecy)}</p>${ai.next_challenge ? `<p class="s-small">Your challenge: ${esc(ai.next_challenge)}</p>` : ''}` });
  if (!ai) out.push({ theme: 't-ink', html: `<p class="s-kicker">About the AI part</p><h2 class="s-title">The AI writer is taking a nap.</h2><p class="s-text">Your numbers above are real. Replay in a minute to get your personality and roast.</p>` });

  out.push({
    theme: 't-ink',
    html: `<p class="s-kicker">That was ${s.year}</p><h2 class="s-title">${s.joined} joined. ${s.submitted} shipped. ${s.winsCount} won.</h2><p class="s-text">Grab your card and share it before someone else humblebrags first.</p><button class="btn primary" id="to-summary" style="margin-top:22px;align-self:flex-start;position:relative;z-index:6">See my card →</button>`,
  });
  return out;
}

// Floating shapes behind each slide, varied by slide so no two look the same.
function decor(i) {
  const shapes = ['blob', 'ring', 'pill', 'star', 'dot'];
  let out = '';
  for (let k = 0; k < 4; k++) {
    const sh = shapes[(i * 3 + k) % shapes.length];
    const x = (i * 37 + k * 29) % 100, y = (i * 53 + k * 41) % 100;
    const size = 60 + ((i * 17 + k * 23) % 140);
    out += `<i class="sh ${sh}" style="left:${x}%;top:${y}%;--s:${size}px;--d:${6 + ((i + k) % 5)}s;--r:${(i * 45 + k * 70) % 360}deg"></i>`;
  }
  return `<div class="decor" aria-hidden="true">${out}</div>`;
}

function confetti(el) {
  const box = document.createElement('div');
  box.className = 'confetti';
  box.setAttribute('aria-hidden', 'true');
  const cols = ['#7cf5d6', '#8b7bff', '#ff6fb1', '#fff', '#ffb443'];
  for (let k = 0; k < 46; k++) {
    const c = document.createElement('i');
    c.style.cssText = `left:${Math.random() * 100}%;background:${cols[k % cols.length]};--x:${(Math.random() - 0.5) * 200}px;--t:${1.6 + Math.random() * 1.6}s;--dl:${Math.random() * 0.4}s;--rot:${Math.random() * 720}deg`;
    box.appendChild(c);
  }
  el.appendChild(box);
  setTimeout(() => box.remove(), 4000);
}

function syncMute() {
  const b = $('#mute-btn');
  b.textContent = soundtrack.muted ? '🔇' : '🔊';
  b.setAttribute('aria-label', soundtrack.muted ? 'Turn music on' : 'Mute music');
  b.setAttribute('aria-pressed', String(soundtrack.muted));
}
$('#mute-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  soundtrack.setMuted(!soundtrack.muted);
  if (!soundtrack.muted) soundtrack.start();
  syncMute();
});

const story = { idx: 0, timer: null, start: 0, elapsed: 0, paused: false, dur: 6500, slides: [] };

function playStory() {
  const w = state.wrap;
  story.slides = slidesFor(w);
  $('#slides').innerHTML = story.slides
    .map((sl, i) => `<article class="slide ${sl.theme}${sl.burst ? ' burst' : ''}" data-i="${i}" role="group" aria-label="Slide ${i + 1} of ${story.slides.length}">${decor(i)}<div class="slide-in">${sl.html}</div></article>`)
    .join('');
  $('#bars').innerHTML = story.slides.map(() => '<div class="bar"><i></i></div>').join('');
  show('story');
  syncMute();
  soundtrack.start();
  goto(0);
}

function goto(i) {
  if (i < 0) i = 0;
  if (i >= story.slides.length) return endStory();
  const prev = story.idx;
  story.idx = i;
  $$('.slide').forEach((el, j) => {
    el.classList.toggle('on', j === i);
    el.classList.toggle('back', j === i && i < prev);
  });
  if (i !== prev || i === 0) soundtrack.whoosh();
  soundtrack.energy = i === 0 ? 0 : 1;
  $$('.bar i').forEach((b, j) => (b.style.width = j < i ? '100%' : '0%'));
  const el = $$('.slide')[i];
  // replay entrance animations
  [el, ...$('.slide-in', el).children, ...$$('.decor > *', el)].forEach((c) => {
    c.style.animation = 'none';
    void c.offsetWidth;
    c.style.animation = '';
  });
  $$('[data-count]', el).forEach(countUp);
  $$('circle[data-offset]', el).forEach((c) => {
    c.style.strokeDashoffset = c.getAttribute('stroke-dasharray');
    requestAnimationFrame(() => requestAnimationFrame(() => (c.style.strokeDashoffset = c.dataset.offset)));
  });
  if (el.classList.contains('burst')) (confetti(el), setTimeout(() => soundtrack.sparkle(), 350));
  const btn = $('#to-summary', el);
  if (btn) btn.onclick = (e) => (e.stopPropagation(), endStory());
  story.elapsed = 0;
  story.start = performance.now();
  tick();
}

function tick() {
  cancelAnimationFrame(story.timer);
  const loop = (now) => {
    if (!story.paused) {
      const t = story.elapsed + (now - story.start);
      const bar = $$('.bar i')[story.idx];
      if (bar) bar.style.width = Math.min(100, (t / story.dur) * 100) + '%';
      if (t >= story.dur) {
        if (story.idx === story.slides.length - 1) return; // stay on last slide
        return goto(story.idx + 1);
      }
    }
    story.timer = requestAnimationFrame(loop);
  };
  story.timer = requestAnimationFrame(loop);
}

function pause(p) {
  if (p === story.paused) return;
  if (p) story.elapsed += performance.now() - story.start;
  else story.start = performance.now();
  story.paused = p;
}

function countUp(el) {
  const target = Number(el.dataset.count) || 0;
  const t0 = performance.now();
  const d = 900;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / d);
    el.textContent = fmt(Math.round(target * (1 - Math.pow(1 - k, 3))));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function endStory() {
  cancelAnimationFrame(story.timer);
  soundtrack.stop();
  renderSummary();
  show('summary');
}

// Taps, holds, swipes, keys.
(() => {
  let downAt = 0, x0 = 0, held = false, holdT;
  const story$ = $('#story');
  story$.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    downAt = performance.now();
    x0 = e.clientX;
    held = false;
    holdT = setTimeout(() => ((held = true), pause(true)), 220);
  });
  story$.addEventListener('pointerup', (e) => {
    clearTimeout(holdT);
    if (e.target.closest('button')) return;
    if (held) return pause(false);
    const dx = e.clientX - x0;
    if (Math.abs(dx) > 50) return goto(story.idx + (dx < 0 ? 1 : -1));
    if (performance.now() - downAt < 400) goto(story.idx + (e.clientX < window.innerWidth * 0.3 ? -1 : 1));
  });
  story$.addEventListener('pointercancel', () => (clearTimeout(holdT), pause(false)));
  document.addEventListener('keydown', (e) => {
    if (!$('#story').classList.contains('active')) return;
    if (e.key === 'ArrowRight') goto(story.idx + 1);
    if (e.key === 'ArrowLeft') goto(story.idx - 1);
    if (e.key === ' ') (e.preventDefault(), pause(!story.paused));
    if (e.key === 'Escape') endStory();
  });
  $('#story-close').addEventListener('click', endStory);
  document.addEventListener('visibilitychange', () => {
    pause(document.hidden);
    if (!$('#story').classList.contains('active')) return;
    document.hidden ? soundtrack.stop() : soundtrack.start();
  });
})();

/* ---------------- Summary + share card ---------------- */
function renderSummary() {
  const w = state.wrap;
  const s = w.stats;
  const ai = w.ai && !w.ai.error ? w.ai : null;
  drawCard(w);
  $('#detail-ai').innerHTML = `<div class="ai-block"><h3>${esc(s.archetype.name)}</h3>${ai?.headline ? `<p><strong>${esc(ai.headline)}</strong></p>` : ''}${ai?.personality ? `<p>${esc(ai.personality)}</p>` : ''}${ai?.roast ? `<p class="roast">“${esc(ai.roast)}”</p>` : ''}${ai?.prophecy ? `<p>${esc(ai.prophecy)}</p>` : ''}${!ai ? '<p>The AI writer did not answer this time. Your numbers are still real.</p>' : ''}</div>`;
  $('#hack-list').innerHTML = s.hackathons.length
    ? s.hackathons
        .map(
          (h) => `<li><span>${h.url ? `<a href="${esc(h.url)}" target="_blank" rel="noopener">${esc(h.title)}</a>` : esc(h.title)}</span><span style="display:flex;gap:6px">${h.won ? '<span class="tag won">won</span>' : ''}${h.submitted ? '<span class="tag sub">shipped</span>' : '<span class="tag">joined</span>'}</span></li>`
        )
        .join('')
    : `<li>No hackathons found for ${s.year}.</li>`;
  $('#src-list').innerHTML =
    w.sources
      .map((src) => {
        const label = src.status === 'ok' ? (src.partial ? 'read, partly' : 'read') : src.status === 'not_found' ? 'not found' : src.status === 'blocked' ? 'site refused us' : 'could not read';
        return `<li><span>${esc(src.label)} · ${src.profileUrl ? `<a href="${esc(src.profileUrl)}" target="_blank" rel="noopener">@${esc(src.username)}</a>` : '@' + esc(src.username)}</span><span class="tag ${src.status === 'ok' ? 'sub' : 'warn'}">${label}</span></li>`;
      })
      .join('') +
    `<li><span>MLH · public season event list</span><span class="tag">${s.mlh.length ? `${s.mlh.length} matched` : 'none matched'}</span></li>` +
    (s.undated ? `<li><span>${s.undated} hackathon${s.undated === 1 ? '' : 's'} had no dates we could check, so they were left out</span><span class="tag warn">skipped</span></li>` : '') +
    (ai?.model ? `<li><span>Words by ${esc(ai.model)} via Netlify AI Gateway</span><span class="tag">AI</span></li>` : '');
  $('#share-note').textContent = w.id ? 'Your link replays this story for anyone you send it to.' : 'This wrap could not be saved, so there is no share link this time.';
  $('#copy-btn').disabled = !w.id;
}

function wrapText(ctx, text, x, y, maxW, lh, maxLines = 3) {
  const words = String(text).split(/\s+/);
  let line = '', lines = [];
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '…';
  }
  lines.forEach((l, i) => ctx.fillText(l, x, y + i * lh));
  return y + lines.length * lh;
}

async function drawCard(w) {
  await document.fonts?.ready;
  const s = w.stats;
  const ai = w.ai && !w.ai.error ? w.ai : null;
  const c = $('#share-canvas');
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#16112b');
  g.addColorStop(0.55, '#0b0a12');
  g.addColorStop(1, '#2a0f24');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const glow = (x, y, r, col) => {
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, col);
    rg.addColorStop(1, 'transparent');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  };
  glow(W * 0.9, 80, 520, 'rgba(139,123,255,0.45)');
  glow(80, H * 0.55, 460, 'rgba(124,245,214,0.22)');
  glow(W * 0.7, H, 520, 'rgba(255,111,177,0.3)');

  const P = 80;
  ctx.fillStyle = '#7cf5d6';
  ctx.font = '600 30px Inter, sans-serif';
  ctx.fillText(`HACK UNWRAPPED · ${s.year}`, P, 120);
  ctx.fillStyle = '#fff';
  ctx.font = '700 84px "Space Grotesk", sans-serif';
  let y = wrapText(ctx, w.name, P, 220, W - P * 2, 88, 2);
  ctx.font = '500 40px "Space Grotesk", sans-serif';
  const gr = ctx.createLinearGradient(P, 0, W - P, 0);
  gr.addColorStop(0, '#7cf5d6');
  gr.addColorStop(0.5, '#8b7bff');
  gr.addColorStop(1, '#ff6fb1');
  ctx.fillStyle = gr;
  y = wrapText(ctx, s.archetype.name, P, y + 6, W - P * 2, 48, 1);

  const cells = [
    [fmt(s.joined), 'hackathons joined'],
    [fmt(s.submitted), 'shipped'],
    [fmt(s.winsCount), s.winsCount === 1 ? 'win' : 'wins'],
    [`${s.shipRate}%`, 'ship rate'],
    [s.busiestMonth || '—', 'busiest month'],
    [s.topTech[0]?.name || '—', 'top tech'],
  ];
  const top = y + 50, cw = (W - P * 2 - 30) / 2, ch = 170;
  cells.forEach(([v, l], i) => {
    const x = P + (i % 2) * (cw + 30), yy = top + Math.floor(i / 2) * (ch + 24);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    roundRect(ctx, x, yy, cw, ch, 28);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    let size = 76;
    ctx.font = `700 ${size}px "Space Grotesk", sans-serif`;
    while (ctx.measureText(v).width > cw - 60 && size > 34) ctx.font = `700 ${(size -= 4)}px "Space Grotesk", sans-serif`;
    ctx.fillText(v, x + 30, yy + 98);
    ctx.fillStyle = '#a7a2c3';
    ctx.font = '500 28px Inter, sans-serif';
    ctx.fillText(l, x + 30, yy + 142);
  });
  let yq = top + 3 * (ch + 24) + 30;
  if (ai?.roast || ai?.headline) {
    ctx.fillStyle = '#f4f2ff';
    ctx.font = 'italic 500 34px Inter, sans-serif';
    wrapText(ctx, `“${ai.roast || ai.headline}”`, P, yq + 10, W - P * 2, 46, 3);
  }
  ctx.fillStyle = '#7d7899';
  ctx.font = '500 26px Inter, sans-serif';
  ctx.fillText(ai?.model ? 'Read from real profiles · words by AI via Netlify AI Gateway' : 'Read from real public profiles', P, H - 104);
  ctx.fillStyle = '#c9c4e6';
  ctx.font = '600 28px Inter, sans-serif';
  ctx.fillText(`${location.host}${w.id ? '/w/' + w.id : ''}`, P, H - 62);
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const shareUrl = () => (state.wrap?.id ? `${location.origin}/w/${state.wrap.id}` : location.origin);
const cardBlob = () => new Promise((r) => $('#share-canvas').toBlob(r, 'image/png'));

$('#download-btn').addEventListener('click', async () => {
  const b = await cardBlob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b);
  a.download = `hack-unwrapped-${state.wrap.year}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$('#copy-btn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(shareUrl());
    toast('Link copied');
  } catch {
    prompt('Copy your link', shareUrl());
  }
});
$('#share-btn').addEventListener('click', async () => {
  const w = state.wrap;
  const text = `My ${w.year} in hackathons: ${w.stats.joined} joined, ${w.stats.submitted} shipped, ${w.stats.winsCount} won. I'm ${w.stats.archetype.name}.`;
  try {
    const b = await cardBlob();
    const file = new File([b], 'hack-unwrapped.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], text, url: shareUrl() });
    if (navigator.share) return await navigator.share({ text, url: shareUrl() });
  } catch (e) {
    if (e?.name === 'AbortError') return;
  }
  try {
    await navigator.clipboard.writeText(`${text} ${shareUrl()}`);
    toast('Copied text and link');
  } catch {}
});
$('#replay').addEventListener('click', () => (soundtrack.init(), playStory()));

/* ---------------- Boot ---------------- */
function boot() {
  renderExamples();
  setupDevpostBookmark();
  if (awaitDevpostPages()) return;
  const m = location.pathname.match(/^\/w\/([a-z0-9]{6,12})/);
  if (m) openShared(m[1]);
  else show('landing');
}
window.addEventListener('popstate', () => {
  if (!location.pathname.startsWith('/w/')) show('landing');
});
boot();
