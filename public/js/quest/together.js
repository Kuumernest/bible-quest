// Playing together: duels, group battles, custom challenges, tournaments,
// church leagues and leaderboards. Turn-based: each player answers the same
// questions in their own time.

import { el, toast, copyText } from '../util.js';
import { put } from './put.js';
import * as api from './api.js';
import { runGame } from './quest.js';

const KIND_NAME = { duel: '1 vs 1 duel', group: 'Group battle', custom: 'Custom challenge', tournament: 'Tournament' };
const shareLink = (hash) => `${location.origin}${location.pathname}${hash}`;
const when = (t) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function page(main, title, ...children) {
  document.title = `${title} · Bible Quest`;
  put(main, el('div', { class: 'quest' }, ...children));
}

async function share(title, hash) {
  const url = shareLink(hash);
  if (navigator.share) {
    try { await navigator.share({ title, text: `${title} on Bible Quest`, url }); return; } catch { /* cancelled */ }
  }
  toast((await copyText(url)) ? 'Link copied. Send it to your friends.' : url);
}

async function needPlayer(main) {
  const m = await api.loadMe().catch(() => null);
  if (!m) { location.hash = '#/'; return null; }
  return m;
}

// ---------- Hub ----------

export async function together(main) {
  page(main, 'Together', el('p', { class: 'muted', text: 'Loading…' }));
  const m = await needPlayer(main);
  if (!m) return;
  let data; let leagues; let week; let all;
  try {
    [data, leagues, week, all] = await Promise.all([api.get('challenges'), api.get('leagues'), api.get('leaderboard?period=week'), api.get('leaderboard')]);
  } catch (e) { page(main, 'Together', el('div', { class: 'error-box', text: e.message })); return; }

  const codeBox = el('input', { maxlength: '8', placeholder: 'Code, e.g. K7PQ2M', 'aria-label': 'Challenge or league code', autocapitalize: 'characters' });
  const join = el('form', { class: 'quick', onsubmit: async (e) => {
    e.preventDefault();
    const c = codeBox.value.trim().toUpperCase();
    if (!c) return;
    try { await api.get(`challenges/${c}`); location.hash = `#/challenge/${c}`; return; } catch { /* maybe a league */ }
    try { await api.post(`leagues/${c}/join`); toast('You joined the league.'); location.hash = `#/league/${c}`; } catch (x) { toast('No challenge or league has that code.'); }
  } }, codeBox, el('button', { type: 'submit', class: 'btn btn-primary', text: 'Join' }));

  const create = (kind, extra = {}) => async () => {
    try {
      const r = await api.post('challenges', { kind, ...extra });
      location.hash = `#/challenge/${r.id}`;
    } catch (e) { toast(e.message); }
  };

  const books = data.books;
  const bookSel = el('select', { multiple: true, size: '6', 'aria-label': 'Books to ask about' }, ...books.map((b) => el('option', { value: b.id, text: b.name })));
  const kindBoxes = [['fr', 'Find the reference'], ['cs', 'Complete the verse'], ['we', 'Hebrew and Greek words']].map(([k, t]) => [k, el('input', { type: 'checkbox', checked: true }), t]);
  const count = el('select', { 'aria-label': 'Number of questions' }, ...[5, 7, 10, 15].map((n) => el('option', { value: String(n), text: `${n} questions`, selected: n === 7 })));
  const titleBox = el('input', { maxlength: '60', placeholder: 'Title (optional)', 'aria-label': 'Challenge title' });
  const leagueSel = leagues.items.length ? el('select', { 'aria-label': 'Post to a league' }, el('option', { value: '', text: 'Not in a league' }), ...leagues.items.map((l) => el('option', { value: l.id, text: `Post to ${l.name}` }))) : null;

  page(main, 'Together',
    el('h1', { text: 'Play together' }),
    el('p', { class: 'muted', text: 'Everyone answers the same questions in their own time, 20 seconds each. Faster right answers score more. Challenges never cost lives.' }),
    el('section', { class: 'card' }, el('h2', { text: 'Have a code?' }), join),
    el('section', { class: 'card' }, el('h2', { text: 'Challenge someone' }),
      el('div', { class: 'together-grid' },
        el('button', { type: 'button', class: 'big-choice', onclick: create('duel') }, el('span', { class: 'choice-icon', 'aria-hidden': 'true', text: '⚔️' }), el('strong', { text: '1 vs 1 duel' }), el('span', { class: 'small', text: 'Send a link to one friend.' })),
        el('button', { type: 'button', class: 'big-choice', onclick: create('group') }, el('span', { class: 'choice-icon', 'aria-hidden': 'true', text: '👥' }), el('strong', { text: 'Group battle' }), el('span', { class: 'small', text: 'Up to 50 players: a class, a family, a youth group.' })))),
    el('details', { class: 'card' }, el('summary', {}, el('strong', { text: 'Make your own challenge' })),
      el('p', { class: 'small muted', text: 'Choose the books and the kinds of question. Leave the books empty to use the whole Bible. Hold Ctrl (or Cmd) to pick several books.' }),
      titleBox, bookSel,
      el('div', { class: 'quick' }, ...kindBoxes.map(([, box, t]) => el('label', { class: 'check' }, box, ` ${t}`))),
      el('div', { class: 'quick' }, count, leagueSel,
        el('button', { type: 'button', class: 'btn btn-primary', text: 'Create challenge', onclick: () => create('custom', {
          title: titleBox.value, books: [...bookSel.selectedOptions].map((o) => o.value),
          kinds: kindBoxes.filter(([, b]) => b.checked).map(([k]) => k), questions: +count.value, league: leagueSel?.value || undefined,
        })() }))),
    data.tournaments.length ? el('section', { class: 'card' }, el('h2', { text: '🏆 Tournaments' }),
      el('ul', { class: 'plain-list' }, ...data.tournaments.map((t) => el('li', {},
        el('a', { href: `#/challenge/${t.id}`, text: t.title }),
        el('span', { class: 'small muted', text: ` ${t.state === 'upcoming' ? `starts ${when(t.starts)}` : t.state === 'open' ? `open until ${when(t.ends)}` : 'closed'} · ${t.players} played${t.played ? ' · you played' : ''}` }))))) : null,
    el('section', { class: 'card' }, el('h2', { text: '⛪ Leagues' }),
      el('p', { class: 'small muted', text: 'A league is a church, a class or a group of friends. Its table ranks members by the XP they earned this week, from Monday.' }),
      leagues.items.length ? el('ul', { class: 'plain-list' }, ...leagues.items.map((l) => el('li', {}, el('a', { href: `#/league/${l.id}`, text: l.name }), el('span', { class: 'small muted', text: ` ${l.members} member${l.members === 1 ? '' : 's'} · code ${l.id}` })))) : el('p', { text: 'You are not in a league yet. Join one with a code above, or start one.' }),
      leagueForm(m)),
    data.challenges.length ? el('section', { class: 'card' }, el('h2', { text: 'Your challenges' }),
      el('ul', { class: 'plain-list' }, ...data.challenges.map((c) => el('li', {}, el('a', { href: `#/challenge/${c.id}`, text: c.title }),
        el('span', { class: 'small muted', text: ` ${KIND_NAME[c.kind]} · ${c.players} played${c.finished_at ? ` · your score ${c.score}` : ' · not played yet'}` }))))) : null,
    el('section', { class: 'card' }, el('h2', { text: 'Leaderboards' }),
      el('div', { class: 'boards' },
        board('This week', week.items, 'XP this week'),
        board('All time', all.items, 'XP'))));
}

function leagueForm(m) {
  if (m.user.guest) return el('p', { class: 'small' }, el('a', { href: '#/account/register', text: 'Create an account' }), ' to start a league.');
  const name = el('input', { maxlength: '50', placeholder: 'League name, e.g. Grace Chapel Youth', 'aria-label': 'League name' });
  return el('form', { class: 'quick', onsubmit: async (e) => {
    e.preventDefault();
    try { const r = await api.post('leagues', { name: name.value }); location.hash = `#/league/${r.id}`; } catch (x) { toast(x.message); }
  } }, name, el('button', { type: 'submit', class: 'btn', text: 'Start a league' }));
}

function board(title, items, unit) {
  return el('div', {}, el('h3', { text: title }),
    items.length ? el('ol', { class: 'board' }, ...items.map((b, i) => el('li', { class: b.you ? 'you' : '' }, el('span', { text: `${i + 1}. ${b.name}` }), el('span', { class: 'muted', text: `${Number(b.xp).toLocaleString()} ${unit}` }))))
      : el('p', { class: 'small muted', text: 'No registered players yet.' }));
}

// ---------- One challenge ----------

export async function challenge(main, id) {
  page(main, 'Challenge', el('p', { class: 'muted', text: 'Loading…' }));
  const m = await needPlayer(main);
  if (!m) return;
  let c;
  try { c = await api.get(`challenges/${id}`); } catch (e) {
    page(main, 'Challenge', el('div', { class: 'card' }, el('p', { text: e.message }), el('a', { class: 'btn', href: '#/together', text: 'Back' })));
    return;
  }
  const play = el('button', { type: 'button', class: 'btn btn-primary', text: c.playing ? 'Continue playing' : 'Play now', onclick: async () => {
    play.disabled = true;
    try { const g = await api.post(`challenges/${c.id}/play`); runGame(main, g); } catch (e) { toast(e.message); play.disabled = false; }
  } });
  const canPlay = c.state === 'open' && !c.played;
  page(main, c.title,
    el('a', { href: '#/together', class: 'btn-link', text: '← Together' }),
    el('h1', { text: c.title }),
    el('p', { class: 'muted', text: `${KIND_NAME[c.kind]} by ${c.by} · ${c.questions} questions, ${c.seconds} seconds each${c.books ? ` · ${c.books.join(', ')}` : ''}` }),
    c.kind === 'tournament' ? el('p', { text: `Open from ${when(c.starts)} to ${when(c.ends)}.` }) : null,
    el('section', { class: 'card challenge-code' },
      el('span', { class: 'small muted', text: 'Code' }), el('span', { class: 'code', text: c.id }),
      el('div', { class: 'quick' },
        el('button', { type: 'button', class: 'btn', text: 'Share the link', onclick: () => share(c.title, `#/challenge/${c.id}`) }),
        canPlay ? play : null),
      c.played ? el('p', { text: 'You have played. Share the code and watch the table.' }) : null,
      c.state === 'full' ? el('p', { text: 'This challenge is full.' }) : null,
      c.state === 'upcoming' ? el('p', { text: 'This tournament has not started yet.' }) : null,
      c.state === 'closed' ? el('p', { text: 'This challenge has closed.' }) : null,
      !c.played && canPlay ? el('p', { class: 'small muted', text: 'One try each. No lives used.' }) : null),
    c.outcome ? el('p', { class: 'banner-soft big', text: `🏆 ${c.outcome}` }) : null,
    el('section', { class: 'card' }, el('h2', { text: 'Results' }),
      c.entries.length ? el('ol', { class: 'board results-board' }, ...c.entries.map((e) => el('li', { class: e.you ? 'you' : '' },
        el('span', { text: `${e.rank ? `${e.rank}. ` : ''}${e.name}${e.you ? ' (you)' : ''}` }),
        el('span', { class: 'muted', text: e.done ? `${e.score} points · ${e.correct} right` : 'playing…' }))))
        : el('p', { class: 'muted', text: 'Nobody has played yet. Be the first.' })));
}

// ---------- One league ----------

export async function league(main, id) {
  page(main, 'League', el('p', { class: 'muted', text: 'Loading…' }));
  const m = await needPlayer(main);
  if (!m) return;
  let l;
  try { l = await api.get(`leagues/${id}`); } catch (e) {
    if (e.code === 'not_member') {
      page(main, 'League', el('div', { class: 'card' }, el('p', { text: 'You are not in this league yet.' }),
        el('button', { type: 'button', class: 'btn btn-primary', text: 'Join the league', onclick: async () => { try { await api.post(`leagues/${id}/join`); league(main, id); } catch (x) { toast(x.message); } } })));
      return;
    }
    page(main, 'League', el('div', { class: 'card' }, el('p', { text: e.message }), el('a', { class: 'btn', href: '#/together', text: 'Back' })));
    return;
  }
  page(main, l.name,
    el('a', { href: '#/together', class: 'btn-link', text: '← Together' }),
    el('h1', { text: `⛪ ${l.name}` }),
    el('section', { class: 'card challenge-code' }, el('span', { class: 'small muted', text: 'League code' }), el('span', { class: 'code', text: l.id }),
      el('div', { class: 'quick' },
        el('button', { type: 'button', class: 'btn', text: 'Invite with a link', onclick: () => share(l.name, `#/league/${l.id}`) }),
        el('a', { class: 'btn', href: '#/together', text: 'Post a challenge to this league' }),
        !l.owner ? el('button', { type: 'button', class: 'btn-link small', text: 'Leave league', onclick: async () => { if (!confirm('Leave this league?')) return; await api.post(`leagues/${l.id}/leave`); location.hash = '#/together'; } }) : null)),
    el('section', { class: 'card' }, el('h2', { text: 'This week' }), el('p', { class: 'small muted', text: `XP earned since Monday ${new Date(l.weekStart).toLocaleDateString()}.` }),
      el('ol', { class: 'board' }, ...l.table.map((r) => el('li', { class: r.you ? 'you' : '' }, el('span', { text: `${r.rank}. ${r.name}${r.you ? ' (you)' : ''}` }), el('span', { class: 'muted', text: `${r.week.toLocaleString()} XP this week · ${r.total.toLocaleString()} total` }))))),
    l.challenges.length ? el('section', { class: 'card' }, el('h2', { text: 'League challenges' }),
      el('ul', { class: 'plain-list' }, ...l.challenges.map((c) => el('li', {}, el('a', { href: `#/challenge/${c.id}`, text: c.title }), el('span', { class: 'small muted', text: ` ${c.players} played` }))))) : null);
}
