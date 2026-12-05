// Main-column views other than the reader.
import * as data from './data.js';
import * as store from './store.js';
import { posName, defBlock, rootSection, occurrenceSection, section } from './study.js';
import { el, fold, escapeRe, richText, plural, toast } from './util.js';
import { app } from './app.js';

const href = (key) => `#/${key.split('.').join('/')}`;
const loading = () => el('p', { class: 'loading', text: 'Loading…' });
const errorBox = (err, retry) => el('div', { class: 'error-box' }, err.message, retry ? el('button', { type: 'button', class: 'btn', text: 'Try again', onclick: retry }) : null);
const head = (title, ...extra) => el('div', { class: 'view-head' }, el('h1', { text: title }), ...extra);

// ---------- Search ----------

let folded = null;
async function foldedTexts() {
  if (!folded) folded = (await data.searchText()).map(fold);
  return folded;
}

// Regex that finds a folded term in original text ("caesar" also matches "Cæsar").
function highlightRe(terms) {
  const parts = terms.map((t) => {
    let p = escapeRe(t.word).replace(/ae/g, '(?:ae|æ)').replace(/'/g, "['’]").replace(/-/g, '[-–]').replace(/ /g, '\\s+');
    return `(?<![\\p{L}])${p}${t.prefix ? '[\\p{L}]*' : '(?![\\p{L}])'}`;
  });
  return parts.length ? new RegExp(parts.join('|'), 'giu') : null;
}

function marked(text, re) {
  const span = el('span', { class: 't' });
  if (!re) { span.textContent = text; return span; }
  let last = 0;
  for (const m of text.matchAll(re)) {
    span.append(text.slice(last, m.index), el('mark', { text: m[0] }));
    last = m.index + m[0].length;
  }
  span.append(text.slice(last));
  return span;
}

export function parseQuery(q) {
  q = q.trim();
  if (!q) return { kind: 'empty' };
  const sm = /^([HG])0*(\d+)[a-z]?$/i.exec(q);
  if (sm) return { kind: 'strongs', id: `${sm[1].toUpperCase()}${sm[2]}` };
  const ref = data.parseReference(q);
  if (ref && (ref.explicitChapter || ref.error)) return { kind: 'ref', ref };
  const terms = [];
  const re = /"([^"]+)"|(\S+)/g;
  let m;
  while ((m = re.exec(q))) {
    if (m[1]) terms.push({ word: fold(m[1]).replace(/[^\p{L}' -]/gu, ' ').trim().replace(/\s+/g, ' '), phrase: true });
    else {
      const w = fold(m[2]).replace(/[^\p{L}'*-]/gu, '');
      if (w.replace(/\*/g, '')) terms.push({ word: w.replace(/\*/g, ''), prefix: w.endsWith('*') });
    }
  }
  return terms.length ? { kind: 'words', terms } : { kind: 'empty' };
}

export async function search(main, q, scope = 'all') {
  const query = parseQuery(q);
  const box = el('input', { type: 'search', value: q, 'aria-label': 'Search the Bible', style: 'flex:1;min-width:14rem' });
  const sc = el('select', { 'aria-label': 'Search scope' },
    ...[['all', 'Whole Bible'], ['OT', 'Old Testament'], ['NT', 'New Testament'], ...data.manifest.books.map((b) => [b.id, b.name])]
      .map(([v, t]) => el('option', { value: v, text: t, selected: v === scope })));
  const form = el('form', { class: 'filters', onsubmit: (e) => { e.preventDefault(); location.hash = `#/search/${encodeURIComponent(box.value)}/${sc.value}`; } },
    box, sc, el('button', { type: 'submit', class: 'btn btn-primary', text: 'Search' }));
  const help = el('p', { class: 'small muted', text: 'Words: all must appear (add * for word beginnings, e.g. lov*). "Exact phrase" in quotes. A reference such as John 3:16, Psalm 23 or Romans 8:28-39 opens the passage. A Strong\'s number such as H7225 or G26 lists every verse where that word is translated.' });
  const out = el('div', {}, loading());
  main.replaceChildren(head('Search'), form, help, out);
  document.title = 'Search · KJV Word Explorer';

  if (query.kind === 'empty') { out.replaceChildren(); return; }
  if (query.kind === 'ref') {
    if (query.ref.error) { out.replaceChildren(el('p', { text: query.ref.error })); return; }
    const { book, chapter, verse, end } = query.ref;
    if (!end) { app.go({ book: book.id, chapter, verse: verse || undefined }); return; }
    return passage(out, book, chapter, verse || 1, end);
  }
  try {
    const texts = await data.searchText();
    const books = data.manifest.books;
    const inScope = (i) => {
      if (scope === 'all') return true;
      const b = books.find((x) => i >= x.start && i < x.start + x.total);
      return scope === b.testament || scope === b.id;
    };
    let hits = [];
    let re = null;
    if (query.kind === 'strongs') {
      const num = await data.lexNumber(query.id);
      hits = (await data.concordance(query.id)).filter(inScope);
      const e = num?.d?.length ? await data.lexEntry(num.d[0]) : null;
      out.replaceChildren(el('p', {}, el('a', { href: `#/lexicon/${e ? e.dStrong : query.id}`, text: query.id }), e ? ` ${e.lemma} (${e.translit}) "${e.gloss}": ` : ': ',
        `${plural(hits.length, 'verse')}.`), el('p', { class: 'small muted', text: 'Verses where the KJV links an English word to this Strong\'s number.' }));
    } else {
      const f = await foldedTexts();
      const res = query.terms.map((t) => new RegExp(`(?<![\\p{L}])${escapeRe(t.word)}${t.prefix ? '' : '(?![\\p{L}])'}`, 'u'));
      for (let i = 0; i < f.length; i++) if (inScope(i) && res.every((r) => r.test(f[i]))) hits.push(i);
      re = highlightRe(query.terms);
      out.replaceChildren(el('p', { text: `${plural(hits.length, 'verse')} found.` }));
    }
    const list = el('ol', { class: 'results' });
    let shown = 0;
    const more = el('button', { type: 'button', class: 'btn', text: 'Show more' });
    const showMore = () => {
      for (const i of hits.slice(shown, shown + 100)) {
        const k = data.keyOfIndex(i);
        list.append(el('li', {}, el('a', { class: 'r', href: href(k), text: data.formatRef(k) }), marked(texts[i], re)));
      }
      shown = Math.min(hits.length, shown + 100);
      more.hidden = shown >= hits.length;
    };
    more.addEventListener('click', showMore);
    showMore();
    out.append(list, more);
  } catch (err) {
    out.replaceChildren(errorBox(err, () => search(main, q, scope)));
  }
}

async function passage(out, book, chapter, verse, end) {
  const texts = await data.searchText();
  const startKey = `${book.id}.${chapter}.${verse}`;
  const endVerse = end.verse || book.verses[end.chapter - 1];
  const endKey = `${book.id}.${end.chapter}.${endVerse}`;
  const a = data.indexOfKey(startKey);
  const b = data.indexOfKey(endKey);
  if (b < a) { out.replaceChildren(el('p', { text: 'The end of that range comes before its start.' })); return; }
  const list = el('ol', { class: 'results' });
  for (let i = a; i <= b; i++) {
    const k = data.keyOfIndex(i);
    list.append(el('li', {}, el('a', { class: 'r', href: href(k), text: data.formatRef(k) }), el('span', { class: 't', text: texts[i] })));
  }
  out.replaceChildren(el('h2', { text: data.formatRef(startKey, endKey) }), list);
}

// ---------- Bible dictionary (Easton) ----------

export async function dictionary(main, key) {
  document.title = 'Bible dictionary · KJV Word Explorer';
  if (key) {
    main.replaceChildren(loading());
    try {
      const e = await data.dictEntry(key);
      if (!e) { main.replaceChildren(head('Not found'), el('p', {}, el('a', { href: '#/dictionary', text: 'Back to the dictionary' }))); return; }
      main.replaceChildren(head(e.term, el('a', { href: '#/dictionary', text: '← All entries' })),
        el('div', { class: 'dict-body' }, richText(e.body, (ev, ref) => { ev.preventDefault(); app.go(ref); })),
        el('p', { class: 'small muted', text: 'Easton\'s Bible Dictionary (1897), public domain. Its views are those of its 19th-century author.' }));
      document.title = `${e.term} · Bible dictionary`;
    } catch (err) { main.replaceChildren(errorBox(err, () => dictionary(main, key))); }
    return;
  }
  const box = el('input', { type: 'search', placeholder: 'Find an entry, e.g. Abraham, covenant, Jerusalem', 'aria-label': 'Find a dictionary entry', style: 'width:100%;max-width:30rem' });
  const list = el('ul', { class: 'results' });
  const count = el('p', { class: 'small muted' });
  main.replaceChildren(head('Bible dictionary'), el('p', { class: 'small muted', text: 'Easton\'s Bible Dictionary (1897): 3,964 entries on people, places and terms in the Bible.' }), box, count, list);
  try {
    const idx = await data.dictIndex();
    const run = () => {
      const q = fold(box.value.trim());
      const starts = idx.filter((r) => fold(r[0]).startsWith(q));
      const contains = q ? idx.filter((r) => !fold(r[0]).startsWith(q) && fold(r[0]).includes(q)) : [];
      const rows = [...starts, ...contains];
      count.textContent = `${plural(rows.length, 'entry', 'entries')}`;
      list.replaceChildren(...rows.slice(0, 200).map((r) => el('li', {}, el('a', { href: `#/dictionary/${encodeURIComponent(r[1])}`, text: r[0] }))));
    };
    box.addEventListener('input', run);
    run();
    box.focus();
  } catch (err) { list.replaceChildren(errorBox(err)); }
}

// ---------- Original-language dictionary ----------

export async function lexicon(main, id) {
  document.title = 'Hebrew and Greek dictionary · KJV Word Explorer';
  if (id) return lexiconEntry(main, id);
  const box = el('input', { type: 'search', placeholder: 'English meaning, Strong\'s number, transliteration or Hebrew/Greek word', 'aria-label': 'Search the Hebrew and Greek dictionary', style: 'width:100%;max-width:34rem' });
  const lang = el('select', { 'aria-label': 'Language' }, el('option', { value: '', text: 'Hebrew and Greek' }), el('option', { value: 'H', text: 'Hebrew/Aramaic' }), el('option', { value: 'G', text: 'Greek' }));
  const list = el('ul', { class: 'results' });
  const count = el('p', { class: 'small muted' });
  main.replaceChildren(head('Hebrew and Greek dictionary'),
    el('p', { class: 'small muted', text: 'STEPBible brief lexicons (TBESH, TBESG), keyed to extended Strong\'s numbers.' }),
    el('div', { class: 'filters' }, box, lang), count, list);
  try {
    const idx = await data.lexIndex();
    const f = idx.map((r) => [fold(r[1]), fold(r[2]).replace(/[.]/g, ''), fold(r[3])]);
    const run = () => {
      const raw = box.value.trim();
      const q = fold(raw).replace(/[.]/g, '');
      let rows = [];
      if (!q) rows = [];
      else if (/^[hg]?\d+[a-z]?$/i.test(raw)) {
        const n = parseInt(raw.replace(/\D/g, ''), 10);
        const L = /^[hg]/i.test(raw) ? raw[0].toUpperCase() : null;
        rows = idx.filter((r) => parseInt(r[0].slice(1), 10) === n && (!L || r[0][0] === L));
      } else {
        const wordRe = new RegExp(`(?<![\\p{L}])${escapeRe(q)}`, 'u');
        idx.forEach((r, i) => {
          const [lem, tr, gl] = f[i];
          const score = gl === q ? 0 : wordRe.test(gl) ? 1 : (lem === q || tr === q) ? 0 : (lem.startsWith(q) || tr.startsWith(q)) ? 2 : gl.includes(q) ? 3 : -1;
          if (score >= 0) rows.push([score, r]);
        });
        rows = rows.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      }
      if (lang.value) rows = rows.filter((r) => r[0][0] === lang.value);
      count.textContent = q ? plural(rows.length, 'entry', 'entries') : '';
      list.replaceChildren(...rows.slice(0, 150).map((r) => el('li', {},
        el('a', { class: 'r', href: `#/lexicon/${r[0]}`, text: r[0] }),
        el('span', { style: `font-family:${r[0][0] === 'G' ? 'var(--greek-font)' : 'var(--hebrew-font)'};font-size:1.2rem`, text: r[1] }), ' ',
        el('em', { text: r[2] }), ' — ', r[3], el('span', { class: 'muted small', text: ` (${posName(r[4])})` }))));
    };
    box.addEventListener('input', run);
    lang.addEventListener('change', run);
    run(); // pick up anything typed while the index was loading
    box.focus();
  } catch (err) { list.replaceChildren(errorBox(err)); }
}

async function lexiconEntry(main, id) {
  main.replaceChildren(loading());
  try {
    const base = data.baseOf(id);
    const num = await data.lexNumber(base);
    const dStrongs = num?.d || [];
    const entries = (await Promise.all(dStrongs.map((d) => data.lexEntry(d)))).filter(Boolean);
    const entry = entries.find((e) => e.dStrong === id) || entries.find((e) => !e.variant) || entries[0];
    if (!entry) { main.replaceChildren(head(id), el('p', { text: 'No dictionary entry for this number.' })); return; }
    const isG = id[0] === 'G';
    const parts = [
      head(`${entry.lemma}`, el('a', { href: '#/lexicon', text: '← Search the dictionary' })),
      el('dl', { class: 'facts', style: 'max-width:34rem' },
        el('dt', { text: 'Strong\'s' }), el('dd', { class: 'sid', text: `${base} (${entry.dStrong})` }),
        el('dt', { text: 'Language' }), el('dd', { text: isG ? 'Greek' : (entry.pos.startsWith('A:') ? 'Aramaic' : 'Hebrew') }),
        el('dt', { text: 'Transliteration' }), el('dd', { text: entry.translit }),
        el('dt', { text: 'Part of speech' }), el('dd', { text: posName(entry.pos) }),
        el('dt', { text: 'Meaning' }), el('dd', { text: entry.gloss })),
      section('Definition', defBlock(entry.def), el('div', { class: 'src', text: `Source: STEPBible ${isG ? 'TBESG' : 'TBESH'}, CC BY 4.0` })),
    ];
    if (entries.length > 1) {
      parts.push(section('Senses distinguished by STEPBible', ...entries.map((e) => el('div', { class: `sense${e === entry ? ' here' : ''}` },
        el('a', { href: `#/lexicon/${e.dStrong}`, text: e.gloss }), el('span', { class: 'tag', text: e.dStrong })))));
    }
    if (num?.r?.length) {
      parts.push(section('KJV renderings', el('div', { class: 'renderings' }, ...num.r.map(([w, n]) => el('span', { text: `${w} (${n})` }))),
        el('div', { class: 'src', text: 'Source: counted from the CrossWire KJV links' })));
    }
    parts.push(await rootSection(base));
    if (num) parts.push(occurrenceSection(base, num, null));
    main.replaceChildren(el('div', { class: 'prose' }, ...parts));
    document.title = `${entry.lemma} ${base} · KJV Word Explorer`;
  } catch (err) { main.replaceChildren(errorBox(err, () => lexiconEntry(main, id))); }
}

// ---------- Verse comparison ----------

export async function compare(main) {
  document.title = 'Verse comparison · KJV Word Explorer';
  const s = store.get();
  const input = el('input', { type: 'text', placeholder: 'Add a verse or range, e.g. John 1:1 or Gen 1:1-3', 'aria-label': 'Verse to add', style: 'flex:1;min-width:14rem' });
  const form = el('form', { class: 'filters', onsubmit: (e) => {
    e.preventDefault();
    const r = data.parseReference(input.value);
    if (!r || r.error || !r.explicitChapter) { toast(r?.error || 'Enter a verse reference such as John 1:1'); return; }
    const a = data.indexOfKey(`${r.book.id}.${r.chapter}.${r.verse || 1}`);
    const endV = r.end ? (r.end.verse || r.book.verses[r.end.chapter - 1]) : (r.verse || r.book.verses[r.chapter - 1]);
    const b = data.indexOfKey(`${r.book.id}.${r.end ? r.end.chapter : r.chapter}.${endV}`);
    const keys = [];
    for (let i = a; i <= Math.min(b, a + 29); i++) keys.push(data.keyOfIndex(i));
    store.update((st) => { for (const k of keys) if (!st.compare.includes(k)) st.compare.push(k); });
    compare(main);
  } }, input, el('button', { type: 'submit', class: 'btn btn-primary', text: 'Add' }),
  s.compare.length ? el('button', { type: 'button', class: 'btn', text: 'Clear all', onclick: () => { store.update((st) => { st.compare = []; }); compare(main); } }) : null);
  const grid = el('div', { class: 'compare-grid' });
  main.replaceChildren(head('Verse comparison'),
    el('p', { class: 'small muted', text: 'Place verses side by side with their Hebrew or Greek text and word-for-word glosses. The KJV is the only translation in this app, so comparison is between passages.' }),
    form, grid);
  if (!s.compare.length) { grid.append(el('p', { class: 'empty', text: 'No verses yet. Add one above, or use "Compare" on any verse.' })); return; }
  for (const key of s.compare) {
    const card = el('div', { class: 'card' }, el('p', { class: 'loading', text: 'Loading…' }));
    grid.append(card);
    data.verse(key).then((v) => {
      card.replaceChildren(
        el('h3', {}, el('a', { href: href(key), text: data.formatRef(key) }),
          el('button', { type: 'button', class: 'btn-link small', text: 'Remove', 'aria-label': `Remove ${data.formatRef(key)}`, onclick: () => { store.update((st) => { st.compare = st.compare.filter((x) => x !== key); }); compare(main); } })),
        el('p', { class: 't', text: data.verseTokensText(v) }),
        el('div', { class: `interlinear${v.o[0] && v.o[0][5] !== 'G' ? ' rtl' : ''}` },
          ...v.o.map((o) => el('div', { class: `il ${o[5]}` }, el('span', { class: 'f', text: o[0].replace(/\//g, '') }), el('span', { text: o[4].replace(/\//g, ' ') })))));
    }).catch((err) => card.replaceChildren(errorBox(err)));
  }
}

// ---------- Reading plans ----------

export const PLANS = [
  { id: 'year', name: 'Whole Bible in a year', days: 365, books: (b) => true },
  { id: 'nt90', name: 'New Testament in 90 days', days: 90, books: (b) => b.testament === 'NT' },
  { id: 'gospels30', name: 'The four Gospels in 30 days', days: 30, books: (b) => ['Matt', 'Mark', 'Luke', 'John'].includes(b.id) },
  { id: 'psprov60', name: 'Psalms and Proverbs in 60 days', days: 60, books: (b) => ['Ps', 'Prov'].includes(b.id) },
];

// Split chapters into days of roughly equal length (by verse count), in order.
export function planDays(plan) {
  const chapters = [];
  for (const b of data.manifest.books.filter(plan.books)) b.verses.forEach((n, i) => chapters.push({ book: b.id, chapter: i + 1, n }));
  const total = chapters.reduce((a, c) => a + c.n, 0);
  const days = Array.from({ length: plan.days }, () => []);
  let acc = 0;
  chapters.forEach((c, i) => {
    const remainingChapters = chapters.length - i;
    let d = Math.min(plan.days - 1, Math.floor((acc / total) * plan.days));
    // Keep at least one chapter for every remaining day.
    d = Math.max(d, plan.days - remainingChapters);
    days[d].push(c);
    acc += c.n;
  });
  return days;
}

const todayStr = () => new Date().toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.floor((Date.parse(b) - Date.parse(a)) / 86400000);

export function plans(main) {
  document.title = 'Reading plans · KJV Word Explorer';
  const s = store.get();
  const active = s.plan && PLANS.find((p) => p.id === s.plan.id);
  if (!active) {
    main.replaceChildren(head('Reading plans'), el('p', { class: 'small muted', text: 'Plans split the chapters into days of similar length, in Bible order. Progress is saved on this device.' }),
      el('ul', { class: 'results' }, ...PLANS.map((p) => el('li', {}, el('strong', { text: p.name }), ' ',
        el('button', { type: 'button', class: 'btn', text: 'Start today', onclick: () => { store.update((st) => { st.plan = { id: p.id, start: todayStr(), done: {} }; }); plans(main); app.refresh(); } })))));
    return;
  }
  const days = planDays(active);
  const today = Math.min(days.length, Math.max(1, daysBetween(s.plan.start, todayStr()) + 1));
  const done = Object.keys(s.plan.done).length;
  let showAll = false;
  const list = el('div');
  const renderDays = () => {
    const from = showAll ? 1 : Math.max(1, today - 3);
    const to = showAll ? days.length : Math.min(days.length, today + 7);
    list.replaceChildren();
    for (let d = from; d <= to; d++) {
      const cb = el('input', { type: 'checkbox', checked: !!s.plan.done[d], 'aria-label': `Day ${d} done` });
      cb.addEventListener('change', () => { store.update((st) => { if (cb.checked) st.plan.done[d] = true; else delete st.plan.done[d]; }); plans(main); });
      list.append(el('div', { class: 'plan-day' }, cb, el('strong', { text: `Day ${d}${d === today ? ' (today)' : ''}` }),
        days[d - 1].length
          ? el('span', {}, ...days[d - 1].flatMap((c, i) => [i ? ', ' : '', el('a', { href: `#/${c.book}/${c.chapter}`, text: `${data.bookById(c.book).name} ${c.chapter}` })]))
          : el('span', { class: 'muted', text: 'No new chapter (the previous day was long). Catch up or review.' })));
    }
  };
  renderDays();
  main.replaceChildren(head(active.name),
    el('p', { class: 'small muted', text: `Started ${s.plan.start}. Day ${today} of ${days.length}. ${done} of ${days.length} days done.` }),
    el('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(days.length), 'aria-valuenow': String(done) }, el('div', { style: `width:${(100 * done) / days.length}%` })),
    list,
    el('div', { class: 'actions' },
      el('button', { type: 'button', class: 'btn', text: 'Show all days', onclick: (e) => { showAll = true; renderDays(); e.target.remove(); } }),
      el('button', { type: 'button', class: 'btn', text: 'Stop this plan', onclick: () => { if (confirm('Stop this plan and clear its progress?')) { store.update((st) => { st.plan = null; }); plans(main); app.refresh(); } } })));
}

// ---------- Collections ----------

export async function collection(main, id) {
  const s = store.get();
  const c = s.collections.find((x) => x.id === id);
  if (!c) { main.replaceChildren(head('Collection not found'), el('p', { text: 'It may have been deleted.' })); return; }
  document.title = `${c.name} · KJV Word Explorer`;
  const name = el('input', { type: 'text', value: c.name, 'aria-label': 'Collection name' });
  name.addEventListener('change', () => { store.update((st) => { st.collections.find((x) => x.id === id).name = name.value.trim() || c.name; }); app.refresh(); });
  const list = el('ul', { class: 'results' });
  main.replaceChildren(head(c.name), el('div', { class: 'filters' }, name,
    el('button', { type: 'button', class: 'btn', text: 'Delete collection', onclick: () => { if (confirm(`Delete the collection "${c.name}"?`)) { store.update((st) => { st.collections = st.collections.filter((x) => x.id !== id); }); app.refresh(); location.hash = '#/bible'; } } })), list);
  if (!c.items.length) list.append(el('li', { class: 'empty', text: 'Empty. Add verses or word studies with "Add to collection".' }));
  const texts = await data.searchText().catch(() => null);
  c.items.forEach((item, idx) => {
    const remove = el('button', { type: 'button', class: 'btn-link small', text: 'Remove', onclick: () => { store.update((st) => { st.collections.find((x) => x.id === id).items.splice(idx, 1); }); collection(main, id); app.refresh(); } });
    if (item.type === 'verse') {
      list.append(el('li', {}, el('a', { class: 'r', href: href(item.ref), text: data.formatRef(item.ref) }), texts ? el('span', { class: 't', text: texts[data.indexOfKey(item.ref)] }) : null, ' ', remove));
    } else {
      const st = s.studies.find((x) => x.id === item.id);
      if (!st) return;
      list.append(el('li', {}, el('span', { class: 'tag', text: 'Word study' }), ' ',
        el('a', { href: href(st.ref), onclick: (e) => { e.preventDefault(); app.openWord(st.ref, st.ti, true); } }, `"${st.word}" · ${st.strongs.join(' + ')} · ${data.formatRef(st.ref)}`), ' ', remove));
    }
  });
}

// ---------- About and corrections ----------

export async function about(main) {
  document.title = 'About the data · KJV Word Explorer';
  const m = data.manifest;
  const pct = (a, b) => `${((100 * a) / b).toFixed(1)}%`;
  const statusRow = (t) => {
    const s = m.stats.linkStatus[t];
    const total = Object.values(s).reduce((a, n) => a + n, 0);
    return el('tr', {}, el('td', { text: t === 'OT' ? 'Old Testament' : 'New Testament' }), ...['u', 'l', 'g', 'a', 'n'].map((k) => el('td', { text: `${(s[k] || 0).toLocaleString()} (${pct(s[k] || 0, total)})` })));
  };
  const w = m.stats.words;
  main.replaceChildren(el('div', { class: 'prose' },
    el('h1', { text: 'About the data' }),
    el('p', { text: 'This app shows the King James Version exactly as the CrossWire source has it, apart from a short published list of corrections, and links each English word to the Hebrew, Aramaic or Greek behind it using established open datasets. No text, link or definition is generated by AI. Where the data cannot say something, the app says so.' }),
    el('h2', { text: 'Sources and licences' }),
    el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'Source' }), el('th', { text: 'Version' }), el('th', { text: 'Licence' }), el('th', { text: 'Used for' }))),
      el('tbody', {}, ...m.sources.map((s) => el('tr', {}, el('td', {}, el('a', { href: s.home, target: '_blank', rel: 'noopener', text: s.name })), el('td', { text: s.version }), el('td', { text: s.licence }), el('td', { text: s.attribution }))))),
    el('h2', { text: 'How much of the text is linked' }),
    el('p', { text: `Old Testament: ${pct(w.OT.linked, w.OT.words)} of English words are inside a link to a Strong's number; ${pct(w.OT.supplied, w.OT.words)} were supplied by the translators (italics). New Testament: ${pct(w.NT.linked, w.NT.words)} linked; ${pct(w.NT.supplied, w.NT.words)} supplied. The rest are mostly small words that translate part of a neighbouring Hebrew or Greek word.` }),
    el('p', { text: 'Links are made by CrossWire at phrase level: "In the beginning" links to one Hebrew word. Each linked Strong\'s number is then matched to a word in STEPBible\'s Hebrew or Greek text of the same verse:' }),
    el('table', {}, el('thead', {}, el('tr', {}, el('th', {}), el('th', { text: 'One match' }), el('th', { text: 'Same word repeated' }), el('th', { text: 'Chosen by gloss' }), el('th', { text: 'Not resolved' }), el('th', { text: 'No match' }))),
      el('tbody', {}, statusRow('OT'), statusRow('NT'))),
    el('p', { class: 'small muted', text: `"Not resolved" and "No match" words show dictionary information only, with a note. In the New Testament, grammar always comes from CrossWire's Robinson parsing. ${m.stats.versesWithoutOriginal.length} verses have no STEPBible tokens under the KJV verse number: ${m.stats.versesWithoutOriginal.map((k) => data.formatRef(k)).join(', ')}.` }),
    el('h2', { text: 'What is not provided' }),
    el('ul', {},
      el('li', { text: 'English synonyms: no openly licensed synonym list for Bible words exists. The app shows the other English words the KJV uses for the same original word instead.' }),
      el('li', { text: 'Contextual explanation in prose: the app shows the sense STEPBible assigns in each verse, not commentary.' }),
      el('li', { text: 'Theological interpretation: not provided.' }),
      el('li', { text: 'Other translations: only the KJV is included. The data files are organised by verse id so others can be added later.' })),
    el('h2', { text: 'Text corrections' }),
    el('p', {}, `${m.stats.corrections} words differ from the CrossWire source. Each is backed by at least two other KJV copies. `, el('a', { href: '#/corrections', text: 'See the list.' })),
    el('h2', { text: 'Your data' }),
    el('p', { text: 'Bookmarks, highlights, notes, history, plans, studies and collections are stored only in this browser. Nothing is sent anywhere. Use Export backup in Tools to keep a copy.' }),
    el('p', { class: 'small muted', text: `Data built ${m.built}. ${m.stats.crossReferences.kept.toLocaleString()} cross references (votes above zero). ${m.stats.dictionaryEntries.toLocaleString()} dictionary entries. ${m.stats.lexiconEntries.toLocaleString()} lexicon entries.` })));
}

export async function correctionsView(main) {
  document.title = 'Text corrections · KJV Word Explorer';
  main.replaceChildren(loading());
  try {
    const list = await data.corrections();
    main.replaceChildren(el('div', { class: 'prose' },
      el('h1', { text: 'Text corrections' }),
      el('p', { text: 'These words differ from the CrossWire KJV module 3.1. Each was compared with other KJV copies (eBible.org, Project Gutenberg, thiagobodruk, kaiserlik, Blue Letter Bible). None has yet been checked against a scan of a printed 1769 edition. Corrected words are shown with a wavy underline in the reader.' }),
      el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'Verse' }), el('th', { text: 'Change' }), el('th', { text: 'Type' }), el('th', { text: 'Supported by' }))),
        el('tbody', {}, ...list.map((c) => el('tr', {},
          el('td', {}, el('a', { href: href(c.verse), text: data.formatRef(c.verse) })),
          el('td', { text: c.insert ? `"${c.insert}" inserted after "${c.insertAfter}"` : `${c.from} → ${c.to}` }),
          el('td', { text: c.type }),
          el('td', { text: c.evidence.join(', ') + (c.note ? `. ${c.note}` : '') })))))));
  } catch (err) { main.replaceChildren(errorBox(err, () => correctionsView(main))); }
}
