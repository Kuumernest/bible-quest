// The Scripture reader: one chapter, every English word interactive.
import * as data from './data.js';
import * as store from './store.js';
import * as actions from './actions.js';
import { showPopover, hidePopover } from './study.js';
import { el, $, $$ } from './util.js';
import { app } from './app.js';
import * as readaloud from './readaloud.js';

const LANG = { H: 'Hebrew', A: 'Aramaic', G: 'Greek' };
const canHover = window.matchMedia('(hover: hover) and (pointer: fine)');
let current = null; // { book, chapter, verses }
let renderId = 0;
let hoverTimer = null;

export const currentChapter = () => current;
let pendingRead = false;

export function neighbour(book, chapter, step) {
  const books = data.manifest.books;
  let b = books.findIndex((x) => x.id === book);
  let c = chapter + step;
  if (c < 1) { b -= 1; if (b < 0) return null; c = books[b].verses.length; } else if (c > books[b].verses.length) { b += 1; if (b >= books.length) return null; c = 1; }
  return { book: books[b].id, chapter: c };
}

export async function render(main, book, chapter, targetVerse) {
  const id = ++renderId;
  const b = data.bookById(book);
  hidePopover();
  closeMenu();
  const s = store.get();
  const prev = neighbour(book, chapter, -1);
  const next = neighbour(book, chapter, 1);
  const interToggle = el('input', { type: 'checkbox', checked: s.settings.interlinear });
  interToggle.addEventListener('change', () => { store.update((st) => { st.settings.interlinear = interToggle.checked; }); render(main, book, chapter); });
  const versesBox = el('div', { class: 'verses', lang: 'en' }, el('p', { class: 'loading', text: 'Loading…' }));
  const readBox = el('div', { class: 'read-box' });
  const pagerBtn = (to, label, cls = 'btn') => el('button', { type: 'button', class: cls, disabled: !to, onclick: () => to && app.go({ book: to.book, chapter: to.chapter }) }, label);
  main.replaceChildren(
    el('div', { class: 'reader-head' },
      el('h1', { id: 'chapterTitle', text: `${b.name} ${chapter}` }),
      el('div', { class: 'reader-opts' }, el('label', {}, interToggle, 'Show original text'))),
    readBox,
    versesBox,
    el('div', { class: 'pager' },
      pagerBtn(prev, `← ${prev ? `${data.bookById(prev.book).name} ${prev.chapter}` : 'Previous'}`),
      pagerBtn(next, `${next ? `${data.bookById(next.book).name} ${next.chapter}` : 'Next'} →`, 'btn btn-primary')));
  document.title = `${b.name} ${chapter} · KJV Word Explorer`;

  let verses;
  try {
    verses = await data.chapter(book, chapter);
  } catch (err) {
    if (id !== renderId) return;
    versesBox.replaceChildren(el('div', { class: 'error-box' }, err.message,
      el('button', { type: 'button', class: 'btn', text: 'Try again', onclick: () => render(main, book, chapter, targetVerse) })));
    return;
  }
  if (id !== renderId) return;
  current = { book, chapter, verses };

  const frag = document.createDocumentFragment();
  verses.forEach((v, i) => frag.append(renderVerse(v, `${book}.${chapter}.${i + 1}`, i + 1, s.settings.interlinear)));
  versesBox.replaceChildren(frag);
  applyMarks();

  // Read aloud: verse by verse, carrying on into the next chapter if chosen.
  const readOpts = {
    key: `${book}.${chapter}`, title: `${b.name}, chapter ${chapter}.`, box: versesBox,
    getVerses: () => verses.map((v) => data.verseTokensText(v)),
    onEnd: next ? () => { readaloud.markMoving(true); pendingRead = true; app.go({ book: next.book, chapter: next.chapter }); } : null,
  };
  const rc = readaloud.controls(readOpts);
  if (rc) readBox.replaceChildren(rc);
  if (pendingRead) {
    pendingRead = false;
    readaloud.markMoving(false);
    readaloud.readChapter({ ...readOpts, verses: readOpts.getVerses() });
  }

  store.update((st) => {
    st.history = [{ book, chapter, at: Date.now() }, ...st.history.filter((h) => !(h.book === book && h.chapter === chapter))].slice(0, 200);
  });

  const target = targetVerse && $(`#v${targetVerse}`, versesBox);
  if (target) {
    target.classList.add('target');
    target.scrollIntoView({ block: 'center' });
  } else {
    main.scrollTop = 0;
    window.scrollTo(0, 0);
  }
}

function renderVerse(v, key, n, interlinear) {
  const row = el('div', { class: 'verse', id: `v${n}`, dataset: { key } });
  row.append(el('button', { type: 'button', class: 'vnum', 'aria-label': `Verse ${n} actions`, 'aria-haspopup': 'menu', text: String(n), dataset: { verse: key } }));
  const body = el('span', { class: 'vtext' });
  let title = null;
  v.w.forEach((t, i) => {
    const text = typeof t === 'string' ? t : t[0];
    const link = typeof t === 'string' ? -1 : t[1];
    const flags = typeof t === 'string' ? 0 : t[2];
    let cls = 'w';
    if (link >= 0) cls += ' linked';
    if (flags & 1) cls += ' supplied';
    if (flags & 2) cls += ' divine';
    if (flags & 8) cls += ' corrected';
    const span = el('span', { class: cls, dataset: { t: String(i), l: String(link) }, text });
    const parent = flags & 4 ? (title ??= body.appendChild(el('span', { class: 'superscription' }))) : body;
    if (parent.childNodes.length) parent.append(' ');
    parent.append(span);
  });
  row.append(body, el('span', { class: 'vmarks' }));
  if (interlinear && v.o.length) {
    row.append(el('div', { class: `interlinear${v.o[0][5] !== 'G' ? ' rtl' : ''}`, 'aria-label': `Original ${LANG[v.o[0][5]]} text` },
      ...v.o.map((o) => el('div', { class: `il ${o[5]}` },
        el('span', { class: 'f', text: o[0].replace(/\//g, '') }), el('span', { text: o[1] }), el('span', { text: o[4].replace(/\//g, ' ') })))));
  }
  return row;
}

// Highlights, bookmarks, note markers from the personal store.
export function applyMarks() {
  if (!current) return;
  const s = store.get();
  for (const row of $$('.verse')) {
    const key = row.dataset.key;
    const hl = s.highlights[key];
    const body = $('.vtext', row);
    body.style.background = hl ? `color-mix(in srgb, ${hl} 70%, transparent)` : '';
    body.classList.toggle('hl-bg', !!hl);
    const marks = $('.vmarks', row);
    marks.replaceChildren();
    if (s.bookmarks[key]) marks.append(el('span', { title: 'Bookmarked', 'aria-label': 'Bookmarked', text: '🔖' }));
    if (s.notes[key]) marks.append(el('button', { type: 'button', class: 'btn-link', title: 'Note', 'aria-label': 'Open note', text: '📝', onclick: () => actions.noteDialog(key) }));
  }
}

export function markSelection(key, ti) {
  $$('.w.active').forEach((x) => x.classList.remove('active'));
  $$('.verse.selected').forEach((x) => x.classList.remove('selected'));
  if (!key) return;
  const row = $(`.verse[data-key="${key}"]`);
  if (!row) return;
  row.classList.add('selected');
  if (ti === undefined || ti === null) return;
  const w = $(`.w[data-t="${ti}"]`, row);
  if (!w) return;
  const l = w.dataset.l;
  const group = l !== '-1' ? $$(`.w[data-l="${l}"]`, row) : [w];
  group.forEach((x) => x.classList.add('active'));
}

// ---------- Interaction ----------

export function wire(main) {
  main.addEventListener('mouseover', (e) => {
    if (!canHover.matches || !store.get().settings.hover) return;
    const w = e.target.closest('.w');
    if (!w) return;
    const row = w.closest('.verse');
    groupFor(w).forEach((x) => x.classList.add('hl'));
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => showPopover(w, row.dataset.key, +w.dataset.t), 180);
  });
  main.addEventListener('mouseout', (e) => {
    const w = e.target.closest('.w');
    if (!w || w.contains(e.relatedTarget)) return;
    groupFor(w).forEach((x) => x.classList.remove('hl'));
    clearTimeout(hoverTimer);
    hidePopover();
  });
  main.addEventListener('click', (e) => {
    const num = e.target.closest('.vnum');
    if (num) { openMenu(num, num.dataset.verse); return; }
    const w = e.target.closest('.w');
    if (w) {
      clearTimeout(hoverTimer);
      hidePopover();
      app.openWord(w.closest('.verse').dataset.key, +w.dataset.t);
    }
  });
  window.addEventListener('scroll', hidePopover, { passive: true });
  document.addEventListener('click', (e) => {
    const menu = $('#verseMenu');
    if (menu && !menu.contains(e.target) && !e.target.closest('.vnum')) closeMenu();
  });
}

function groupFor(w) {
  const l = w.dataset.l;
  return l !== '-1' ? $$(`.w[data-l="${l}"]`, w.closest('.verse')) : [w];
}

export function closeMenu() {
  const m = $('#verseMenu');
  if (m) {
    const opener = m._opener;
    m.remove();
    opener?.setAttribute('aria-expanded', 'false');
  }
}

function openMenu(btn, key) {
  const existing = $('#verseMenu');
  if (existing && existing._key === key) { closeMenu(); return; }
  closeMenu();
  const s = store.get();
  const item = (label, fn) => el('button', { type: 'button', class: 'btn', text: label, onclick: () => { fn(); closeMenu(); } });
  const menu = el('div', { id: 'verseMenu', class: 'menu', role: 'menu', 'aria-label': `${data.formatRef(key)} actions` },
    el('div', { class: 'small muted', style: 'margin-bottom:.35rem', text: data.formatRef(key) }),
    el('div', { class: 'row' },
      item(s.bookmarks[key] ? 'Remove bookmark' : 'Bookmark', () => actions.toggleBookmark(key)),
      item(s.notes[key] ? 'Edit note' : 'Note', () => actions.noteDialog(key)),
      item('Copy', () => actions.copyVerse(key)),
      item('Share', () => actions.shareVerse(key))),
    el('div', { class: 'small muted', text: 'Highlight' }),
    actions.highlightPicker(key, closeMenu),
    el('div', { class: 'row' },
      item('Compare', () => actions.addToCompare(key)),
      item('Collection', () => actions.collectionDialog({ type: 'verse', ref: key }, data.formatRef(key))),
      item('Commentaries', () => app.openVerse(key)),
      item('Cross references', () => app.openVerse(key))));
  menu._key = key;
  menu._opener = btn;
  btn.setAttribute('aria-expanded', 'true');
  const row = btn.closest('.verse');
  row.append(menu);
  menu.style.left = '0';
  menu.style.top = `${btn.offsetTop + btn.offsetHeight + 4}px`;
  menu.querySelector('button')?.focus();
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu(); btn.focus(); } });
}
