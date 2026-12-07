// Left panel: books, personal library and study tools.
import * as data from './data.js';
import * as store from './store.js';
import { el, $, downloadFile, toast, plural, appDownloads } from './util.js';
import { app } from './app.js';

let tab = 'books';
let openBook = null;
let hlFilter = '';

const TABS = [['books', 'Books'], ['library', 'My study'], ['tools', 'Tools']];
const refLink = (key, extra) => el('a', { href: `#/${key.split('.').join('/')}` }, data.formatRef(key), extra ? el('span', { class: 'meta', text: extra }) : null);
const when = (ts) => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export function render(root, current) {
  const tabs = el('div', { class: 'nav-tabs', role: 'tablist' }, ...TABS.map(([id, label]) => el('button', {
    type: 'button', role: 'tab', 'aria-selected': tab === id ? 'true' : 'false', text: label,
    onclick: () => { tab = id; render(root, current); },
  })));
  const display = el('div', { class: 'actions drawer-display', role: 'group', 'aria-label': 'Display' },
    el('button', { type: 'button', class: 'btn', text: 'A−', 'aria-label': 'Smaller text', onclick: () => app.setFont(-1) }),
    el('button', { type: 'button', class: 'btn', text: 'A+', 'aria-label': 'Larger text', onclick: () => app.setFont(1) }),
    el('button', { type: 'button', class: 'btn', text: document.documentElement.classList.contains('dark') ? 'Light theme' : 'Dark theme', onclick: () => { app.toggleTheme(); render(root, current); } }));
  const body = el('div', { role: 'tabpanel' });
  if (tab === 'books') books(body, current);
  else if (tab === 'library') library(body);
  else tools(body);
  root.replaceChildren(display, tabs, body);
}

function books(body, current) {
  const curBook = current?.book;
  if (openBook === null) openBook = curBook;
  for (const t of ['OT', 'NT']) {
    body.append(el('h2', { text: t === 'OT' ? 'Old Testament' : 'New Testament' }));
    const grid = el('div', { class: 'book-grid' });
    for (const b of data.manifest.books.filter((x) => x.testament === t)) {
      const btn = el('button', { type: 'button', class: b.id === curBook ? 'current' : '', 'aria-expanded': openBook === b.id ? 'true' : 'false', text: b.name });
      btn.addEventListener('click', () => {
        if (b.verses.length === 1) { app.go({ book: b.id, chapter: 1 }); return; }
        openBook = openBook === b.id ? '' : b.id;
        render($('#left'), current);
      });
      grid.append(btn);
      if (openBook === b.id && b.verses.length > 1) {
        const chs = el('div', { class: 'chapter-grid', style: 'grid-column:1/-1', 'aria-label': `${b.name} chapters` });
        b.verses.forEach((_, i) => chs.append(el('button', {
          type: 'button', class: b.id === curBook && current?.chapter === i + 1 ? 'current' : '', text: String(i + 1),
          'aria-label': `${b.name} ${i + 1}`, onclick: () => app.go({ book: b.id, chapter: i + 1 }),
        })));
        grid.append(chs);
      }
    }
    body.append(grid);
  }
}

function library(body) {
  const s = store.get();

  body.append(el('h2', { text: 'Reading history' }));
  const hist = el('ul', { class: 'list' });
  s.history.slice(0, 12).forEach((h) => {
    const b = data.bookById(h.book);
    if (b) hist.append(el('li', {}, el('a', { href: `#/${h.book}/${h.chapter}` }, `${b.name} ${h.chapter}`, el('span', { class: 'meta', text: when(h.at) }))));
  });
  body.append(s.history.length ? hist : el('p', { class: 'empty', text: 'Chapters you read appear here.' }));

  body.append(el('h2', { text: 'Bookmarks' }));
  const bms = Object.entries(s.bookmarks).sort((a, b) => b[1] - a[1]);
  const bl = el('ul', { class: 'list' });
  for (const [k, ts] of bms) {
    bl.append(el('li', {}, refLink(k, when(ts)), el('button', { type: 'button', class: 'btn-link small', 'aria-label': `Remove bookmark ${data.formatRef(k)}`, text: 'Remove', onclick: () => { store.update((st) => delete st.bookmarks[k]); app.refresh(); } })));
  }
  body.append(bms.length ? bl : el('p', { class: 'empty', text: 'Use a verse number to bookmark a verse.' }));

  body.append(el('h2', { text: 'Highlights' }));
  const hls = Object.entries(s.highlights);
  const colors = [...new Set(hls.map(([, c]) => c))];
  if (colors.length > 1) {
    body.append(el('div', { class: 'colors', style: 'display:flex;gap:.3rem;margin-bottom:.3rem' },
      el('button', { type: 'button', class: 'btn-link small', text: 'All', onclick: () => { hlFilter = ''; app.refresh(); } }),
      ...colors.map((c) => el('button', { type: 'button', class: 'swatch', style: `background:${c};width:1.2rem;height:1.2rem;cursor:pointer`, 'aria-label': `Show ${c} highlights`, onclick: () => { hlFilter = c; app.refresh(); } }))));
  }
  const hl = el('ul', { class: 'list' });
  hls.filter(([, c]) => !hlFilter || c === hlFilter)
    .sort((a, b) => data.indexOfKey(a[0]) - data.indexOfKey(b[0]))
    .forEach(([k, c]) => hl.append(el('li', {}, el('span', { class: 'swatch', style: `background:${c}` }), refLink(k))));
  body.append(hls.length ? hl : el('p', { class: 'empty', text: 'Highlighted verses appear here.' }));

  body.append(el('h2', { text: 'Notes' }));
  const notes = Object.entries(s.notes).sort((a, b) => b[1].updated - a[1].updated);
  const nl = el('ul', { class: 'list' });
  for (const [k, n] of notes) nl.append(el('li', {}, refLink(k, n.text.slice(0, 90))));
  body.append(notes.length ? nl : el('p', { class: 'empty', text: 'Notes you write on verses appear here.' }));

  body.append(el('h2', { text: 'Saved word studies' }));
  const sl = el('ul', { class: 'list' });
  for (const st of s.studies) {
    sl.append(el('li', {},
      el('a', { href: `#/${st.ref.split('.').join('/')}`, onclick: (e) => { e.preventDefault(); app.openWord(st.ref, st.ti, true); } },
        `"${st.word}" · ${st.strongs.join(' + ')}`, el('span', { class: 'meta', text: data.formatRef(st.ref) })),
      el('button', { type: 'button', class: 'btn-link small', text: 'Remove', 'aria-label': `Remove saved study ${st.word}`, onclick: () => {
        store.update((x) => {
          x.studies = x.studies.filter((y) => y.id !== st.id);
          for (const c of x.collections) c.items = c.items.filter((i) => !(i.type === 'study' && i.id === st.id));
        });
        app.refresh();
      } })));
  }
  body.append(s.studies.length ? sl : el('p', { class: 'empty', text: 'Save a word study from the study panel.' }));

  body.append(el('h2', { text: 'Collections' }));
  const cl = el('ul', { class: 'list' });
  for (const c of s.collections) {
    cl.append(el('li', {}, el('a', { href: `#/collection/${c.id}` }, c.name, el('span', { class: 'meta', text: plural(c.items.length, 'item') }))));
  }
  body.append(s.collections.length ? cl : el('p', { class: 'empty', text: 'Group verses and word studies into collections.' }));
  const nm = el('input', { type: 'text', placeholder: 'New collection', 'aria-label': 'New collection name' });
  body.append(el('form', { class: 'actions', onsubmit: (e) => {
    e.preventDefault();
    if (!nm.value.trim()) return;
    store.update((x) => x.collections.push({ id: store.newId(), name: nm.value.trim(), items: [] }));
    app.refresh();
  } }, nm, el('button', { type: 'submit', class: 'btn', text: 'Add' })));
}

function tools(body) {
  const link = (href, label, meta) => el('li', {}, el('a', { href }, label, meta ? el('span', { class: 'meta', text: meta }) : null));
  const s = store.get();
  body.append(el('h2', { text: 'Study tools' }), el('ul', { class: 'list' },
    link('#/plans', 'Reading plans', s.plan ? 'Plan in progress' : 'Read through the Bible on a schedule'),
    link('#/traditions', 'Traditions compared', 'What writers of different traditions say on disputed passages'),
    link('#/compare', 'Verse comparison', plural(s.compare.length, 'verse') + ' selected'),
    link('#/dictionary', 'Bible dictionary', 'Easton\'s Bible Dictionary (1897)'),
    link('#/lexicon', 'Hebrew and Greek dictionary', 'Search by English, Strong\'s number or original word'),
    link('#/search', 'Search the Bible', 'Words, phrases, references, Strong\'s numbers')));

  body.append(el('h2', { text: 'Your data' }),
    el('p', { class: 'small muted', text: 'Everything you save stays in this browser on this device. Export a backup to move it or keep it safe.' }));
  const file = el('input', { type: 'file', accept: 'application/json,.json', 'aria-label': 'Backup file to import' });
  const mode = el('select', { 'aria-label': 'Import mode' }, el('option', { value: 'merge', text: 'Merge with current data' }), el('option', { value: 'replace', text: 'Replace current data' }));
  body.append(el('div', { class: 'actions' },
    el('button', { type: 'button', class: 'btn', text: 'Export backup', onclick: () => downloadFile(`kjv-word-explorer-backup-${new Date().toISOString().slice(0, 10)}.json`, store.exportData()) })),
  el('div', { class: 'actions' }, file, mode,
    el('button', { type: 'button', class: 'btn', text: 'Import', onclick: async () => {
      if (!file.files[0]) { toast('Choose a backup file first'); return; }
      try {
        const r = store.importData(await file.files[0].text(), mode.value);
        toast(`Imported: ${r.bookmarks} bookmarks, ${r.notes} notes, ${r.studies} studies`);
        app.refresh();
      } catch (err) { toast(err.message); }
    } })),
  el('div', { class: 'actions' }, el('button', { type: 'button', class: 'btn', text: 'Delete all my data', onclick: () => {
    if (confirm('Delete all bookmarks, highlights, notes, history, studies, collections and plan progress on this device? This cannot be undone.')) {
      store.clearAll();
      app.refresh();
      toast('All personal data deleted');
    }
  } })));

  const apps = appDownloads({ compact: true });
  if (apps) body.append(el('h2', { text: 'Get the app' }), apps);

  body.append(el('h2', { text: 'About' }), el('ul', { class: 'list' },
    link('#/about', 'Sources, licences and data quality'), link('#/corrections', 'Text corrections')));
}
