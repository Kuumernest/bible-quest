// Commentaries: public-domain notes from ten writers across the main Christian
// traditions, shown beside the verse. The text comes from CrossWire SWORD
// modules (see scripts/build-commentary.py); markers in it become elements here.

import * as data from './data.js';
import * as store from './store.js';
import { el, $ } from './util.js';
import { speakText, stopSpeaking, speechAvailable } from './readaloud.js';

let indexPromise = null;
export const sources = () => (indexPromise ??= data.load('commentary/index.json').then((d) => d.sources));
const fileCache = new Map();
function bookNotes(src, book) {
  const k = `${src}/${book}`;
  if (!fileCache.has(k)) fileCache.set(k, data.load(`commentary/${src}/${book}.json`).catch(() => ({})));
  return fileCache.get(k);
}

// Which writers the reader has switched on (all by default).
export function enabledSources(all) {
  const off = new Set(store.get().settings.commentaryOff || []);
  return all.filter((s) => !off.has(s.id));
}
export function setSourceOn(id, on) {
  store.update((st) => {
    const off = new Set(st.settings.commentaryOff || []);
    if (on) off.delete(id); else off.add(id);
    st.settings.commentaryOff = [...off];
  });
}

// The note that covers a verse: notes reach until the next note begins.
export async function noteFor(src, key) {
  const [book, c, v] = key.split('.');
  const notes = (await bookNotes(src, book))[c];
  if (!notes) return null;
  const n = +v;
  const hit = notes.find((x) => n >= x[0] && n <= x[3]);
  return hit ? { start: hit[0], end: Math.max(hit[1], hit[3]), text: hit[2] } : null;
}

const REF = /^([1-3]?[A-Z][A-Za-z]+)\.(\d+)(?:\.(\d+))?/;

// Turns marked-up note text into DOM nodes. Nothing is parsed as HTML.
export function renderNoteText(text, { limit } = {}) {
  const box = el('div', { class: 'cm-text' });
  let paras = text.split(/\n\n+/);
  let cut = false;
  if (limit) {
    let used = 0;
    const kept = [];
    for (const p of paras) { if (used > limit && kept.length) { cut = true; break; } kept.push(p); used += p.length; }
    paras = kept;
  }
  for (const p of paras) {
    const para = el('p', {});
    const stack = [para];
    const parts = p.split(/(⟦[^⟧]*⟧|‹\/?[ib]›)/);
    for (const part of parts) {
      if (!part) continue;
      const top = stack[stack.length - 1];
      if (part === '‹i›' || part === '‹b›') { const n = el(part[1] === 'i' ? 'em' : 'strong', {}); top.append(n); stack.push(n); continue; }
      if (part === '‹/i›' || part === '‹/b›') { if (stack.length > 1) stack.pop(); continue; }
      if (part.startsWith('⟦')) {
        const [ref, label] = part.slice(1, -1).split('|');
        const m = REF.exec(ref || '');
        if (m && data.bookById(m[1])) top.append(el('a', { href: `#/${m[1]}/${m[2]}${m[3] ? `/${m[3]}` : ''}`, text: label || ref }));
        else top.append(label || '');
        continue;
      }
      top.append(part);
    }
    box.append(para);
  }
  return { box, cut };
}

const plainText = (t) => t.replace(/⟦[^|⟧]*\|([^⟧]*)⟧/g, '$1').replace(/‹\/?[ib]›/g, '');

// The Commentaries section of the verse study panel.
export async function commentarySection(key, { filterOpen = false } = {}) {
  const sec = el('section', { class: 'section commentaries' }, el('h3', {}, 'Commentaries'), el('p', { class: 'loading', text: 'Loading…' }));
  (async () => {
    let all;
    try { all = await sources(); } catch {
      sec.replaceChildren(el('h3', {}, 'Commentaries'), el('p', { class: 'small muted', text: 'Commentaries are not available here.' }));
      return;
    }
    const book = key.split('.')[0];
    const relevant = all.filter((s) => s.books.includes(book));
    const on = enabledSources(relevant);
    const results = await Promise.all(on.map(async (s) => ({ s, note: await noteFor(s.id, key) })));
    const found = results.filter((r) => r.note);
    const [, c] = key.split('.');
    const items = found.map(({ s, note }) => {
      const range = note.start === note.end ? `${c}:${note.start}` : `${c}:${note.start}–${note.end}`;
      const { box, cut } = renderNoteText(note.text, { limit: 1800 });
      const det = el('details', { class: 'cm-item' },
        el('summary', {}, el('span', { class: 'cm-author', text: s.author }), el('span', { class: 'cm-meta', text: ` ${s.tradition} · ${s.years} · on ${range}` })));
      const tools = el('div', { class: 'cm-tools' });
      if (cut) tools.append(el('button', { type: 'button', class: 'btn-link small', text: 'Read the whole note', onclick: (e) => { box.replaceWith(renderNoteText(note.text).box); e.target.remove(); } }));
      if (speechAvailable()) tools.append(el('button', { type: 'button', class: 'btn-link small', text: '🔊 Listen', onclick: () => speakText(`${s.author}, on ${data.formatRef(key)}. ${plainText(note.text)}`) }));
      det.append(box, tools);
      return det;
    });
    const filter = el('details', { class: 'cm-filter', open: filterOpen }, el('summary', { class: 'small', text: `Choose writers (${on.length} of ${relevant.length} on)` }),
      ...relevant.map((s) => el('label', { class: 'cm-check' },
        el('input', { type: 'checkbox', checked: on.includes(s), onchange: (e) => { setSourceOn(s.id, e.target.checked); commentarySection(key, { filterOpen: true }).then((n) => sec.replaceWith(n)); } }),
        ` ${s.author} `, el('span', { class: 'muted small', text: `(${s.tradition})` }))));
    sec.replaceChildren(el('h3', {}, 'Commentaries'),
      el('p', { class: 'small muted', text: 'Notes from writers of different Christian traditions, in their own words. They do not always agree.' }),
      ...(items.length ? items : [el('p', { class: 'small muted', text: 'None of the chosen writers has a note on this verse.' })]),
      filter,
      el('p', { class: 'small' }, el('a', { href: '#/traditions', text: 'Compare traditions on well-known passages' })),
      el('p', { class: 'src', text: 'Source: CrossWire Bible Society SWORD modules (public domain).' }));
    if (items[0]) items[0].open = true;
  })();
  return sec;
}

// Passages where Christian traditions are known to read the text differently.
export const DEBATED = [
  { key: 'Matt.16.18', topic: 'Peter and the rock', question: 'Who or what is the rock the church is built on?' },
  { key: 'Matt.26.26', topic: 'The Lord\'s Supper', question: 'What did Jesus mean by "this is my body"?' },
  { key: 'John.6.53', topic: 'Eating his flesh', question: 'Is this about the Lord\'s Supper, or about faith?' },
  { key: 'John.3.5', topic: 'Born of water', question: 'Does "water" here mean baptism?' },
  { key: 'Acts.2.38', topic: 'Baptism and forgiveness', question: 'How does baptism relate to the remission of sins?' },
  { key: 'Rom.9.13', topic: 'Election', question: 'Is God\'s choice of Jacob about persons and salvation, or nations and roles?' },
  { key: 'Eph.2.8', topic: 'Grace and faith', question: 'What is "the gift of God": faith, grace, or salvation?' },
  { key: 'Jas.2.24', topic: 'Faith and works', question: 'How does James fit with Paul on justification?' },
  { key: 'Heb.6.6', topic: 'Falling away', question: 'Can a true believer fall away?' },
  { key: '1Pet.3.21', topic: 'Baptism doth now save us', question: 'In what sense does baptism save?' },
  { key: 'Rev.20.2', topic: 'The thousand years', question: 'Is the millennium literal and future, or present and spiritual?' },
  { key: 'Gen.1.1', topic: 'Creation', question: 'How do the writers read the opening of Genesis?' },
];

export async function traditionsPage(main) {
  const all = await sources();
  const pick = el('select', { 'aria-label': 'Passage' }, ...DEBATED.map((d, i) => el('option', { value: String(i), text: `${data.formatRef(d.key)}: ${d.topic}` })));
  const body = el('div', { class: 'trad-body' });
  const draw = async () => {
    const d = DEBATED[+pick.value];
    body.replaceChildren(el('p', { class: 'loading', text: 'Loading…' }));
    const v = await data.verse(d.key);
    const book = d.key.split('.')[0];
    const results = await Promise.all(all.filter((s) => s.books.includes(book)).map(async (s) => ({ s, note: await noteFor(s.id, d.key) })));
    const cards = results.filter((r) => r.note).map(({ s, note }) => {
      const { box, cut } = renderNoteText(note.text, { limit: 1500 });
      const card = el('article', { class: 'trad-card' },
        el('h3', {}, s.author), el('p', { class: 'cm-meta', text: `${s.tradition} · ${s.years}` }), box);
      if (cut) card.append(el('button', { type: 'button', class: 'btn-link small', text: 'Read the whole note', onclick: (e) => { box.replaceWith(renderNoteText(note.text).box); e.target.remove(); } }));
      return card;
    });
    const missing = results.filter((r) => !r.note).map((r) => r.s.author);
    body.replaceChildren(
      el('h2', {}, `${data.formatRef(d.key)}: ${d.topic}`),
      el('blockquote', { class: 'trad-verse', text: data.verseTokensText(v) }),
      el('p', { class: 'muted', text: d.question }),
      el('div', { class: 'trad-grid' }, ...cards),
      missing.length ? el('p', { class: 'small muted', text: `No note on this verse from: ${missing.join(', ')}.` }) : null,
      el('p', { class: 'small' }, el('a', { href: `#/${d.key.split('.').join('/')}`, text: 'Read the chapter' })));
  };
  pick.addEventListener('change', draw);
  document.title = 'Traditions compared · KJV Word Explorer';
  main.replaceChildren(el('div', { class: 'page' },
    el('h1', {}, 'Traditions compared'),
    el('p', {}, 'Passages that Christian traditions are known to read differently, with what each writer says, in their own words. Choose a passage. The writers speak for themselves; this page does not decide between them.'),
    pick, body,
    el('h2', {}, 'The writers'),
    el('ul', { class: 'list' }, ...all.map((s) => el('li', {}, el('strong', { text: s.author }), ` (${s.tradition}, ${s.years}). ${s.about}`))),
    el('p', { class: 'small muted', text: 'Not represented: Eastern Orthodox and Jewish commentary, and modern scholarship, because no public-domain English editions with verse-by-verse data were available to use. The Church Fathers appear through the Catena Aurea on the Gospels.' })));
  await draw();
}
