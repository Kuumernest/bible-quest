// Learning: mastery by Bible book, strengths and weak spots, the revision
// queue, recent activity, and the character encyclopedia.

import { el } from '../util.js';
import { put } from './put.js';
import * as api from './api.js';

const MODE_NAME = { showdown: 'Bible Showdown', wai: 'Who Am I?', fr: 'Find the Reference', cs: 'Complete the Scripture', sc: 'Scripture Scramble', we: 'Word Explorer', daily: 'Daily Challenge', rev: 'Revision', challenge: 'Challenges' };
const BOX_NAME = ['Missed (back in 10 minutes)', 'Learning (1 day)', 'Learning (3 days)', 'Mastered (7 days)', 'Mastered (14 days)', 'Mastered (30 days)'];

function page(main, title, ...children) {
  document.title = `${title} · Bible Quest`;
  put(main, el('div', { class: 'quest' }, ...children));
}

export async function learning(main) {
  page(main, 'Learn', el('p', { class: 'muted', text: 'Loading…' }));
  const m = await api.loadMe().catch(() => null);
  if (!m) { location.hash = '#/'; return; }
  let d;
  try { d = await api.get('learning'); } catch (e) { page(main, 'Learn', el('div', { class: 'error-box', text: e.message })); return; }
  const pct = (c, n) => (n ? `${Math.round((c / n) * 100)}%` : '–');
  const started = d.books.filter((b) => b.answered);
  const maxDay = Math.max(1, ...d.days.map((x) => x.n));
  page(main, 'Learn',
    el('h1', { text: 'Your learning' }),
    el('div', { class: 'quick' },
      el('a', { class: 'btn btn-primary', href: '#/play/rev', text: d.retention.due ? `🔁 Review ${d.retention.due} now` : '🔁 Revision' }),
      el('a', { class: 'btn', href: '#/characters', text: '📖 Bible characters' }),
      el('a', { class: 'btn', href: '#/lexicon', text: '🔤 Hebrew and Greek dictionary' }),
      el('a', { class: 'btn', href: '#/plans', text: '🗓 Reading plans' })),
    el('section', { class: 'card' }, el('h2', { text: 'Memory' }),
      el('p', { class: 'small muted', text: 'Every question you answer goes into your memory box. Missed ones come back in 10 minutes; right answers in revision move to longer gaps. After the 7-day step a question counts as mastered.' }),
      el('div', { class: 'boxes' }, ...d.retention.boxes.map((n, i) => el('div', { class: `box-step${i >= 3 ? ' mastered' : ''}` }, el('strong', { text: String(n) }), el('span', { class: 'small', text: BOX_NAME[i] }))))),
    el('section', { class: 'card' }, el('h2', { text: 'Last 14 days' }),
      d.days.length ? el('div', { class: 'spark', role: 'img', 'aria-label': `Answers per day for the last 14 days` },
        ...d.days.map((x) => el('div', { class: 'spark-col', title: `${x.day}: ${x.n} answers, ${pct(x.c, x.n)} right` },
          el('span', { class: 'spark-bar', style: `height:${Math.round((x.n / maxDay) * 100)}%` }), el('span', { class: 'spark-label', text: x.day.slice(8) }))))
        : el('p', { class: 'muted', text: 'Play a game to see your activity here.' })),
    d.weakest.length ? el('section', { class: 'card' }, el('h2', { text: 'Strengths and weak spots' }),
      el('div', { class: 'two-col' },
        el('div', {}, el('h3', { text: 'Strongest books' }), el('ul', { class: 'plain-list' }, ...d.strongest.map((b) => el('li', { text: `${b.name}: ${b.accuracy}% of ${b.answered}` })))),
        el('div', {}, el('h3', { text: 'Needs work' }), el('ul', { class: 'plain-list' }, ...d.weakest.map((b) => el('li', {}, `${b.name}: ${b.accuracy}% of ${b.answered} `, el('a', { href: `#/${b.id}/1`, text: 'read' }))))))) : null,
    el('section', { class: 'card' }, el('h2', { text: 'Accuracy by game' }),
      d.byMode.length ? el('ul', { class: 'plain-list' }, ...d.byMode.map((x) => el('li', { text: `${MODE_NAME[x.mode] || x.mode}: ${pct(x.c, x.n)} of ${x.n}` }))) : el('p', { class: 'muted', text: 'No answers yet.' })),
    el('section', { class: 'card' }, el('h2', { text: 'Bible book mastery' }),
      el('p', { class: 'small muted', text: `Levels: Learner once you have answered from a book, then Bronze at ${d.levels[1].need}, Silver at ${d.levels[2].need} and Gold at ${d.levels[3].need} mastered questions. ${started.length} of 66 books started.` }),
      ...['OT', 'NT'].map((t) => el('div', {}, el('h3', { text: t === 'OT' ? 'Old Testament' : 'New Testament' }),
        el('div', { class: 'mastery-grid' }, ...d.books.filter((b) => b.testament === t).map((b) => el('a', {
          class: `mastery-tile lvl-${b.level.replace(/ /g, '-').toLowerCase()}`, href: `#/${b.id}/1`,
          title: b.answered ? `${b.name}: ${b.answered} answered, ${b.accuracy}% right, ${b.mastered} mastered` : `${b.name}: not started`,
        }, el('span', { class: 'mastery-name', text: b.name }), el('span', { class: 'small', text: b.answered ? `${b.level} · ${b.mastered}` : '·' }))))))));
}

export async function characters(main) {
  page(main, 'Characters', el('p', { class: 'muted', text: 'Loading…' }));
  const m = await api.loadMe().catch(() => null);
  if (!m) { location.hash = '#/'; return; }
  let d;
  try { d = await api.get('characters'); } catch (e) { page(main, 'Characters', el('div', { class: 'error-box', text: e.message })); return; }
  const q = el('input', { type: 'search', placeholder: 'Find a character', 'aria-label': 'Find a character' });
  const list = el('div', { class: 'char-list' });
  const draw = () => {
    const s = q.value.trim().toLowerCase();
    put(list, ...d.items.filter((c) => !s || c.name.toLowerCase().includes(s) || c.facts.some((f) => f.text.toLowerCase().includes(s))).map((c) => el('details', { class: 'card character' },
      el('summary', {}, el('strong', { text: c.name }), el('span', { class: 'small muted', text: ` first in ${c.bookName}` })),
      el('ul', { class: 'char-facts' }, ...c.facts.map((f) => el('li', {}, f.text, el('div', { class: 'small' }, el('a', { href: `#/${f.key.split('.').join('/')}`, text: f.ref }), el('span', { class: 'muted', text: `: ${f.kjv}` }))))))));
  };
  q.addEventListener('input', draw);
  page(main, 'Characters',
    el('a', { href: '#/learn', class: 'btn-link', text: '← Learn' }),
    el('h1', { text: 'Bible characters' }),
    el('p', { class: 'muted', text: 'Facts about each person, each with the KJV verse it comes from. Characters appear here once an administrator has reviewed and published them.' }),
    d.items.length ? q : null,
    d.items.length ? list : el('p', { text: 'No characters have been published yet.' }),
    d.waiting ? el('p', { class: 'small muted', text: `${d.waiting} more ${d.waiting === 1 ? 'is' : 'are'} waiting for review.` }) : null);
  draw();
}
