// Start-up, routing and layout.
import * as data from './data.js';
import * as store from './store.js';
import * as reader from './reader.js';
import * as study from './study.js';
import * as views from './views.js';
import * as library from './library.js';
import { el, $, toast } from './util.js';
import { app } from './app.js';
import * as quest from './quest/quest.js';
import { admin as questAdmin } from './quest/admin.js';
import * as questApi from './quest/api.js';
import * as commentary from './commentary.js';
import * as adventure from './quest/adventure.js';
import * as sound from './quest/sound.js';
import * as together from './quest/together.js';
import * as learn from './quest/learn.js';
import { downloadPage } from './download.js';

const main = $('#main');
const left = $('#left');
const right = $('#right');
const studyRoot = $('#studyRoot');
const scrim = $('#scrim');
const narrow = window.matchMedia('(max-width: 899px)');
const midOrNarrow = window.matchMedia('(max-width: 1199px)');

let route = { name: 'reader' };
let selection = null; // { key, ti, tab: 'word' | 'verse' }

// ---------- Layout: drawers and the study sheet ----------

function openLeft(open) {
  left.classList.toggle('open', open);
  $('#menuBtn').setAttribute('aria-expanded', String(open));
  syncScrim();
  if (open) left.querySelector('button, a')?.focus();
}
function openRight(open) {
  right.classList.toggle('open', open);
  $('#studyBtn').setAttribute('aria-expanded', String(open));
  syncScrim();
}
function syncScrim() {
  const leftOpen = midOrNarrow.matches && left.classList.contains('open');
  const rightOpen = narrow.matches && right.classList.contains('open');
  scrim.hidden = !(leftOpen || rightOpen);
}
app.closeOverlays = () => { openLeft(false); openRight(false); };

// ---------- Study panel ----------

function renderStudy() {
  if (!selection) {
    studyRoot.replaceChildren(el('h2', { class: 'sr-only', text: 'Word study' }),
      el('div', { class: 'word-head' }, el('div', { class: 'eng', text: 'Word study' })),
      el('p', { class: 'small', text: 'Hover over a word to preview it. Click or tap any word to see the Hebrew, Aramaic or Greek behind it: the original script, transliteration, Strong\'s number, part of speech, grammar in this verse, meanings, roots, other KJV renderings and every verse where it occurs.' }),
      el('p', { class: 'small', text: 'Use a verse number for bookmarks, highlights, notes, copying, sharing and cross references.' }),
      el('p', { class: 'small muted', text: 'Dotted underline: linked to an original word. Italics: supplied by the translators. Wavy underline: corrected spelling (see Tools, Text corrections).' }));
    return;
  }
  const tabs = el('div', { class: 'study-tabs', role: 'tablist' },
    ...[['word', 'Word'], ['verse', 'Verse']].map(([id, label]) => el('button', {
      type: 'button', role: 'tab', 'aria-selected': selection.tab === id ? 'true' : 'false', text: label,
      disabled: id === 'word' && (selection.ti === null || selection.ti === undefined),
      onclick: () => { selection.tab = id; renderStudy(); },
    })));
  const body = el('div', { role: 'tabpanel' });
  studyRoot.replaceChildren(tabs, body);
  if (selection.tab === 'word') study.renderWord(body, selection.key, selection.ti);
  else study.renderVerse(body, selection.key).then(() => addWordList(body, selection.key));
}

// Keyboard path to every linked word: a list of buttons in the verse tab.
async function addWordList(body, key) {
  const v = await data.verse(key);
  const seen = new Set();
  const buttons = [];
  v.w.forEach((t, i) => {
    const l = typeof t === 'string' ? -1 : t[1];
    if (l < 0 || seen.has(l)) return;
    seen.add(l);
    const words = v.w.filter((x) => typeof x !== 'string' && x[1] === l).map((x) => x[0]).join(' ');
    buttons.push(el('button', { type: 'button', class: 'btn', text: words, onclick: () => app.openWord(key, i) }));
  });
  if (buttons.length && selection?.key === key) body.append(study.section('Study a word in this verse', el('div', { class: 'actions' }, ...buttons)));
}

app.openWord = async (key, ti, navigate = false) => {
  const [b, c, v] = key.split('.');
  const cur = reader.currentChapter();
  if (navigate || route.name !== 'reader' || !cur || cur.book !== b || cur.chapter !== +c) {
    location.hash = `#/${b}/${c}/${v}`;
    await waitForChapter(b, +c);
  }
  selection = { key, ti: ti ?? null, tab: ti === null || ti === undefined ? 'verse' : 'word' };
  reader.markSelection(key, ti);
  renderStudy();
  if (narrow.matches) openRight(true);
  right.scrollTop = 0;
};
app.openVerse = (key) => {
  const [b, c] = key.split('.');
  const cur = reader.currentChapter();
  if (route.name !== 'reader' || !cur || cur.book !== b || cur.chapter !== +c) location.hash = `#/${key.split('.').join('/')}`;
  selection = { key, ti: null, tab: 'verse' };
  reader.markSelection(key);
  renderStudy();
  if (narrow.matches) openRight(true);
  right.scrollTop = 0;
};
app.openLexicon = (id) => { location.hash = `#/lexicon/${id}`; if (narrow.matches) openRight(false); };

function waitForChapter(b, c) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => {
      const cur = reader.currentChapter();
      if ((cur && cur.book === b && cur.chapter === c) || Date.now() - t0 > 8000) resolve();
      else setTimeout(tick, 50);
    };
    tick();
  });
}

// ---------- Header ----------

function fillHeader() {
  const bs = $('#bookSelect');
  bs.replaceChildren(...['OT', 'NT'].map((t) => el('optgroup', { label: t === 'OT' ? 'Old Testament' : 'New Testament' },
    ...data.manifest.books.filter((b) => b.testament === t).map((b) => el('option', { value: b.id, text: b.name })))));
  bs.addEventListener('change', () => app.go({ book: bs.value, chapter: 1 }));
  $('#chapterSelect').addEventListener('change', (e) => app.go({ book: bs.value, chapter: +e.target.value }));
  $('#searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#searchBox').value.trim();
    if (!q) return;
    const parsed = views.parseQuery(q);
    if (parsed.kind === 'ref' && !parsed.ref.error && !parsed.ref.end) {
      const { book, chapter, verse } = parsed.ref;
      app.go({ book: book.id, chapter, verse: verse || undefined });
    } else {
      location.hash = `#/search/${encodeURIComponent(q)}`;
    }
  });
  [bs, $('#chapterSelect'), $('#searchBox')].forEach((x) => { x.disabled = false; });
}

function syncHeader(book, chapter) {
  const bs = $('#bookSelect');
  const cs = $('#chapterSelect');
  if (!book) return;
  bs.value = book;
  const b = data.bookById(book);
  if (cs.dataset.book !== book) {
    cs.replaceChildren(...b.verses.map((_, i) => el('option', { value: String(i + 1), text: `Chapter ${i + 1}` })));
    cs.dataset.book = book;
  }
  cs.value = String(chapter);
}

function setFont(px) {
  const size = Math.max(14, Math.min(30, px));
  store.update((s) => { s.settings.fontSize = size; });
  document.documentElement.style.setProperty('--read-size', `${size}px`);
}

function syncTheme() {
  const dark = document.documentElement.classList.contains('dark');
  $('#themeIcon').textContent = dark ? '☀️' : '🌙';
  $('#themeBtn').setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
}

// ---------- Routing ----------

app.go = (target) => {
  if (typeof target === 'string') {
    location.hash = `#/${target.split('.').join('/')}`;
  } else {
    const { book, chapter, verse } = target;
    location.hash = `#/${book}/${chapter}${verse ? `/${verse}` : ''}`;
  }
  if (midOrNarrow.matches) openLeft(false);
};

// The study site (bible-study) is the reader alone: <html data-mode="reader">.
const READER_ONLY = document.documentElement.dataset.mode === 'reader';
// The offline apps have no server to play other people through.
const ONLINE_ONLY = questApi.OFFLINE ? ['together', 'challenge', 'league'] : [];
const QUEST_ROUTES = READER_ONLY ? [] : ['home', 'play', 'rewards', 'profile', 'account', 'admin', 'adventure', 'together', 'challenge', 'league', 'learn', 'characters'];

function parseRoute() {
  const [hashPath, queryText = ''] = location.hash.split('?');
  const parts = hashPath.replace(/^#\/?/, '').split('/').map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  const [first = '', ...rest] = parts;
  const query = Object.fromEntries(new URLSearchParams(queryText));
  const named = ['search', 'dictionary', 'lexicon', 'compare', 'plans', 'about', 'corrections', 'collection', 'traditions', 'download'];
  if (named.includes(first)) return { name: first, args: rest };
  if (ONLINE_ONLY.includes(first)) return { name: 'home', args: [], query, quest: true };
  if (QUEST_ROUTES.includes(first)) return { name: first, args: rest, query, quest: true };
  if (!first && !READER_ONLY) return { name: 'home', args: [], query, quest: true };
  if (first === 'bible' || !first) {
    const last = store.get().history[0];
    return { name: 'reader', book: last?.book || 'Gen', chapter: last?.chapter || 1, verse: null, canonical: true };
  }
  const b = data.findBook(first);
  if (!b) return { name: 'reader', book: 'Gen', chapter: 1, verse: null, canonical: true };
  let chapter = Math.min(Math.max(1, parseInt(rest[0], 10) || 1), b.verses.length);
  let verse = parseInt(rest[1], 10) || null;
  if (verse && (verse < 1 || verse > b.verses[chapter - 1])) verse = null;
  const canonical = `#/${b.id}/${chapter}${verse ? `/${verse}` : ''}`;
  return { name: 'reader', book: b.id, chapter, verse, canonical: location.hash !== canonical ? canonical : null };
}

// ---------- Bible Quest navigation ----------

function syncQuestNav(r) {
  document.body.classList.toggle('questing', !!r.quest);
  const map = { account: 'profile', rewards: 'profile', challenge: 'together', league: 'together', characters: 'learn' };
  const section = r.quest ? (map[r.name] || r.name) : r.name === 'lexicon' ? 'learn' : 'bible';
  document.querySelectorAll('.questnav a').forEach((a) => {
    if (a.dataset.section === section) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}
questApi.onMe((m) => {
  const link = document.querySelector('.questnav [data-section=admin]');
  if (link) link.hidden = !(m && m.user.editor);
});

async function onRoute() {
  study.hidePopover();
  const r = parseRoute();
  if (r.name === 'reader' && r.canonical) {
    const c = typeof r.canonical === 'string' ? r.canonical : `#/${r.book}/${r.chapter}`;
    history.replaceState(null, '', c);
  }
  const prevRoute = route;
  route = r;
  if (midOrNarrow.matches) openLeft(false);
  switch (r.name) {
    case 'reader': {
      const cur = reader.currentChapter();
      const sameChapter = prevRoute.name === 'reader' && cur && cur.book === r.book && cur.chapter === r.chapter && main.querySelector('.verses');
      if (sameChapter && r.verse) {
        const row = main.querySelector(`#v${r.verse}`);
        main.querySelectorAll('.verse.target').forEach((x) => x.classList.remove('target'));
        row?.classList.add('target');
        row?.scrollIntoView({ block: 'center' });
      } else if (!sameChapter) {
        if (selection && !selection.key.startsWith(`${r.book}.${r.chapter}.`)) { selection = null; renderStudy(); }
        await reader.render(main, r.book, r.chapter, r.verse);
        if (selection) reader.markSelection(selection.key, selection.ti);
      }
      syncHeader(r.book, r.chapter);
      break;
    }
    case 'search': await views.search(main, r.args[0] || '', r.args[1] || 'all'); break;
    case 'dictionary': await views.dictionary(main, r.args[0]); break;
    case 'lexicon': await views.lexicon(main, r.args[0]); break;
    case 'compare': await views.compare(main); break;
    case 'plans': views.plans(main); break;
    case 'about': await views.about(main); break;
    case 'corrections': await views.correctionsView(main); break;
    case 'collection': await views.collection(main, r.args[0]); break;
    case 'traditions': await commentary.traditionsPage(main); break;
    case 'download': await downloadPage(main); break;
    case 'home': await quest.home(main); break;
    case 'together': await together.together(main); break;
    case 'challenge': await together.challenge(main, r.args[0]); break;
    case 'league': await together.league(main, r.args[0]); break;
    case 'learn': await learn.learning(main); break;
    case 'characters': await learn.characters(main); break;
    case 'adventure':
      if (!r.args[0]) await adventure.map(main);
      else if (r.args[0] === 'world') await adventure.map(main, r.args[1]);
      else await adventure.scene(main, r.args[0]);
      break;
    case 'play': await quest.play(main, r.args[0], r.query); break;
    case 'rewards': await quest.rewards(main); break;
    case 'profile': await quest.profile(main); break;
    case 'account': await quest.account(main, r.args[0]); break;
    case 'admin': await questAdmin(main, r.args[0], r.args[1]); break;
    default: break;
  }
  syncQuestNav(r);
  if (r.name !== 'reader') { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
  library.render(left, reader.currentChapter());
}

app.refresh = () => {
  reader.applyMarks();
  library.render(left, reader.currentChapter());
  $('#storageWarning').hidden = store.isAvailable();
};

// ---------- Start ----------

async function start() {
  store.load();
  $('#storageWarning').hidden = store.isAvailable();
  syncTheme();
  try {
    await data.init();
  } catch (err) {
    main.replaceChildren(el('div', { class: 'error-box' }, err.message, el('button', { type: 'button', class: 'btn', text: 'Try again', onclick: () => location.reload() })));
    return;
  }
  fillHeader();
  reader.wire(main);
  renderStudy();

  $('#menuBtn').addEventListener('click', () => openLeft(!left.classList.contains('open')));
  $('#studyBtn').addEventListener('click', () => openRight(!right.classList.contains('open')));
  $('#closeStudy').addEventListener('click', () => openRight(false));
  scrim.addEventListener('click', () => app.closeOverlays());
  app.setFont = (d) => setFont(store.get().settings.fontSize + d);
  app.toggleTheme = () => {
    const dark = document.documentElement.classList.toggle('dark');
    store.update((s) => { s.settings.theme = dark ? 'dark' : 'light'; });
    syncTheme();
  };
  $('#fontUp').addEventListener('click', () => app.setFont(1));
  $('#fontDown').addEventListener('click', () => app.setFont(-1));
  $('#themeBtn').addEventListener('click', () => app.toggleTheme());
  const soundBtn = $('#soundBtn');
  sound.syncButton(soundBtn);
  soundBtn.addEventListener('click', () => sound.setEnabled(!sound.enabled()));
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (store.get().settings.theme) return;
    document.documentElement.classList.toggle('dark', e.matches);
    syncTheme();
  });
  [narrow, midOrNarrow].forEach((mq) => mq.addEventListener('change', syncScrim));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      study.hidePopover();
      if (document.querySelector('dialog[open]')) return;
      app.closeOverlays();
      return;
    }
    if (route.name !== 'reader' || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest('input, select, textarea, dialog, [role=menu]')) return;
    const cur = reader.currentChapter();
    if (!cur) return;
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    const n = reader.neighbour(cur.book, cur.chapter, step);
    if (n) { e.preventDefault(); app.go(n); }
  });

  store.onChange(() => { $('#storageWarning').hidden = store.isAvailable(); });
  window.addEventListener('hashchange', onRoute);
  await onRoute();
  if (!store.isAvailable()) toast('This browser is not saving data for this page.');
}

start();

// Installable app and offline reading. Not on localhost, where it would hide code changes.
// The offline apps already hold every file, so they need no service worker.
if ('serviceWorker' in navigator && !questApi.OFFLINE && !/^(localhost|127\.)/.test(location.hostname)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
