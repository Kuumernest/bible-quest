// Verse-level actions shared by the reader menu and the study panel.
import * as store from './store.js';
import * as data from './data.js';
import { el, copyText, toast } from './util.js';
import { app } from './app.js';

export const COLORS = [
  ['#fde68a', 'Yellow'], ['#bbf7d0', 'Green'], ['#bfdbfe', 'Blue'], ['#fbcfe8', 'Pink'], ['#fed7aa', 'Orange'],
];

export async function verseCitation(key) {
  const v = await data.verse(key);
  return `${data.formatRef(key)} ${data.verseTokensText(v, { titles: false })} (KJV)`;
}

export function toggleBookmark(key) {
  const on = !store.get().bookmarks[key];
  store.update((s) => { if (on) s.bookmarks[key] = Date.now(); else delete s.bookmarks[key]; });
  toast(on ? `Bookmarked ${data.formatRef(key)}` : 'Bookmark removed');
  app.refresh();
}

export function setHighlight(key, color) {
  store.update((s) => { if (color) s.highlights[key] = color; else delete s.highlights[key]; });
  app.refresh();
}

export function saveNote(key, text) {
  store.update((s) => {
    if (text.trim()) s.notes[key] = { text: text.trim(), updated: Date.now() };
    else delete s.notes[key];
  });
  app.refresh();
}

export async function copyVerse(key) {
  const ok = await copyText(await verseCitation(key));
  toast(ok ? 'Verse copied' : 'Copy failed. Select the text and copy it manually.');
}

export async function shareVerse(key) {
  const text = await verseCitation(key);
  // In the offline apps the page address is local to the device, so share the text alone.
  const local = document.documentElement.dataset.offline === '1';
  const url = local ? '' : `${location.origin}${location.pathname}#/${key.split('.').join('/')}`;
  if (navigator.share) {
    try { await navigator.share(local ? { title: data.formatRef(key), text } : { title: data.formatRef(key), text, url }); return; } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  const ok = await copyText(url ? `${text}\n${url}` : text);
  toast(ok ? (url ? 'Verse and link copied' : 'Verse copied') : 'Sharing is not available here.');
}

export function addToCompare(key) {
  store.update((s) => { if (!s.compare.includes(key)) s.compare.push(key); });
  toast(`${data.formatRef(key)} added to comparison`);
  app.refresh();
}

// Dialog to add an item to one or more collections, or create a new one.
export function collectionDialog(item, label) {
  const dlg = el('dialog', { class: 'card', 'aria-label': 'Add to collection' });
  const same = (i) => i.type === item.type && (i.ref === item.ref) && (i.id === item.id);
  const list = el('div');
  const render = () => {
    list.replaceChildren();
    const cols = store.get().collections;
    if (!cols.length) list.append(el('p', { class: 'empty', text: 'No collections yet. Create one below.' }));
    for (const c of cols) {
      const cb = el('input', { type: 'checkbox', checked: c.items.some(same) });
      cb.addEventListener('change', () => {
        store.update((s) => {
          const col = s.collections.find((x) => x.id === c.id);
          if (cb.checked) col.items.push(item);
          else col.items = col.items.filter((i) => !same(i));
        });
        app.refresh();
      });
      list.append(el('label', { style: 'display:flex;gap:.5rem;align-items:center;padding:.25rem 0' }, cb, c.name));
    }
  };
  const name = el('input', { type: 'text', placeholder: 'New collection name', 'aria-label': 'New collection name' });
  const create = el('button', { type: 'button', class: 'btn', text: 'Create and add' });
  create.addEventListener('click', () => {
    const n = name.value.trim();
    if (!n) { name.focus(); return; }
    store.update((s) => s.collections.push({ id: store.newId(), name: n, items: [item] }));
    name.value = '';
    render();
    app.refresh();
  });
  const close = el('button', { type: 'button', class: 'btn btn-primary', text: 'Done', onclick: () => dlg.close() });
  dlg.append(el('h3', { text: `Add ${label} to a collection` }), list,
    el('div', { class: 'actions' }, name, create), el('div', { class: 'actions' }, close));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  render();
  dlg.showModal();
}

// Note editor dialog.
export function noteDialog(key) {
  const dlg = el('dialog', { class: 'card', 'aria-label': `Note on ${data.formatRef(key)}` });
  const ta = el('textarea', { 'aria-label': 'Note text' });
  ta.value = store.get().notes[key]?.text || '';
  const save = el('button', { type: 'button', class: 'btn btn-primary', text: 'Save note' });
  save.addEventListener('click', () => { saveNote(key, ta.value); toast(ta.value.trim() ? 'Note saved' : 'Note removed'); dlg.close(); });
  const cancel = el('button', { type: 'button', class: 'btn', text: 'Cancel', onclick: () => dlg.close() });
  dlg.append(el('h3', { text: `Note on ${data.formatRef(key)}` }), ta, el('div', { class: 'actions' }, save, cancel));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  ta.focus();
}

// Row of colour swatches for highlighting.
export function highlightPicker(key, after) {
  const current = store.get().highlights[key];
  const wrap = el('div', { class: 'colors', role: 'group', 'aria-label': 'Highlight colour' });
  for (const [c, name] of COLORS) {
    wrap.append(el('button', {
      type: 'button', style: `background:${c}${current === c ? ';border-color:var(--text)' : ''}`,
      'aria-label': `Highlight ${name}`, 'aria-pressed': current === c ? 'true' : 'false',
      onclick: () => { setHighlight(key, c); after?.(); },
    }));
  }
  const custom = el('input', { type: 'color', 'aria-label': 'Custom highlight colour', value: current && !COLORS.some(([c]) => c === current) ? current : '#c4b5fd' });
  custom.addEventListener('change', () => { setHighlight(key, custom.value); after?.(); });
  wrap.append(custom);
  if (current) wrap.append(el('button', { type: 'button', class: 'btn-link', text: 'Remove', onclick: () => { setHighlight(key, null); after?.(); } }));
  return wrap;
}
