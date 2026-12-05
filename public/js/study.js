// Word study: the hover popover and the full study panel.
// Everything shown comes from the data files; where the data cannot say
// something for this occurrence, the panel says so instead of guessing.

import * as data from './data.js';
import * as store from './store.js';
import * as actions from './actions.js';
import { el, $, richText, plural, toast } from './util.js';
import { app } from './app.js';
import { commentarySection } from './commentary.js';

const LANG = { H: 'Hebrew', A: 'Aramaic', G: 'Greek' };
const STATUS = {
  u: { ok: true, text: 'Matched to the original-language word in this verse.' },
  l: { ok: true, text: 'This word occurs more than once in this verse; every occurrence is the same word and sense.' },
  g: { ok: true, text: 'This word occurs more than once in this verse; the match was chosen by STEPBible\'s English gloss.' },
  a: { ok: false, text: 'Several different words in this verse share this Strong\'s number. Which one the KJV word translates is not verified, so verse-specific form and grammar are not shown.' },
  n: { ok: false, text: 'No matching word was found in STEPBible\'s text of this verse. Dictionary information is shown; the verse-specific form is not.' },
};

const tokText = (t) => (typeof t === 'string' ? t : t[0]);
const tokLink = (t) => (typeof t === 'string' ? -1 : t[1]);
const tokFlags = (t) => (typeof t === 'string' ? 0 : t[2]);
// Display form: Hebrew morpheme separators and trailing punctuation removed.
const clean = (form) => form.replace(/\//g, '').replace(/[.,;:·\u0387\u05C3]+$/u, '');
const stress = (t) => t.split('.').map((s) => (/[A-Z]/.test(s) ? s.toUpperCase() : s)).join('·');

// Gather what the data says about one English word in one verse.
export async function wordModel(key, ti) {
  const v = await data.verse(key);
  const token = v.w[ti];
  if (token === undefined) return null;
  const li = tokLink(token);
  const flags = tokFlags(token);
  const phrase = v.w.map((t, i) => [t, i]).filter(([t]) => li >= 0 && tokLink(t) === li).map(([, i]) => i);
  const model = { key, ti, v, token, text: tokText(token), flags, li, phrase: phrase.length ? phrase : [ti] };
  model.english = model.phrase.map((i) => tokText(v.w[i])).join(' ').replace(/[.,;:!?)(]+$/g, '');
  if (li < 0) return model;
  const link = v.l[li];
  model.items = await Promise.all(link.s.map(async (s, i) => {
    const status = link.q[i];
    const x = link.x[i];
    const tok = x >= 0 ? v.o[x] : null;
    const cands = (link.a && link.a[i]) ? link.a[i].map((c) => v.o[c]) : null;
    const num = await data.lexNumber(s);
    const entries = num ? (await Promise.all(num.d.map((d) => data.lexEntry(d)))).filter(Boolean) : [];
    // The entry for this occurrence: STEPBible's disambiguated number when known.
    let entry = null;
    if (tok && status !== 'a') entry = entries.find((e) => e.dStrong === tok[2]) || null;
    if (!entry) entry = entries.find((e) => !e.variant) || entries[0] || null;
    return {
      id: s, status, tok, cands, num, entries, entry,
      greek: link.f ? link.f[i] : null, robinson: link.m ? link.m[i] : null,
      lang: tok ? tok[5] : (s[0] === 'G' ? 'G' : 'H'),
    };
  }));
  // Grammatical markers with no English equivalent (e.g. the object marker) go last.
  const minor = (it) => (/^\[/.test(it.entry?.gloss || '') || /^[GH]:T$/.test(it.entry?.pos || '') ? 1 : 0);
  model.items.sort((a, b) => minor(a) - minor(b));
  return model;
}

// ---------- Popover (desktop hover) ----------

const pop = () => $('#popover');
let popFor = null;

export function hidePopover() {
  popFor = null;
  pop().hidden = true;
}

export async function showPopover(anchor, key, ti) {
  popFor = anchor;
  const p = pop();
  p.replaceChildren(el('div', { class: 'p-k', text: 'Loading…' }));
  p.hidden = false;
  place(anchor);
  let m;
  try { m = await wordModel(key, ti); } catch (err) {
    if (popFor !== anchor) return;
    p.replaceChildren(el('div', { text: err.message }));
    return;
  }
  if (popFor !== anchor || !m) return;
  const rows = [];
  if (m.li < 0) {
    rows.push(el('div', { class: 'p-head' }, el('strong', { text: m.text })));
    rows.push(el('div', { text: m.flags & 1 ? 'Supplied by the KJV translators. There is no corresponding word in the original text.' : 'No original-language link in the source data for this word.' }));
  } else {
    rows.push(el('div', { class: 'p-head' }, el('strong', { text: m.english }), el('span', { class: 'p-id', text: m.items.map((i) => i.id).join(' + ') })));
    for (const it of m.items) {
      const form = it.tok && it.status !== 'a' ? clean(it.tok[0]) : (it.entry?.lemma || it.greek || '');
      const translit = it.tok && it.status !== 'a' ? it.tok[1] : (it.entry?.translit || '');
      rows.push(el('div', {},
        el('span', { class: `p-script ${it.lang}`, text: form }), ' ',
        el('em', { text: translit }), ' ',
        el('span', { class: 'p-k', text: `${LANG[it.lang]}${it.entry?.pos ? ` · ${posName(it.entry.pos)}` : ''}` })));
      if (it.entry) rows.push(el('div', {}, el('span', { class: 'p-k', text: 'Meaning: ' }), it.entry.gloss));
      const sense = contextSense(it);
      if (sense) rows.push(el('div', {}, el('span', { class: 'p-k', text: 'In this verse: ' }), sense));
      if (!STATUS[it.status].ok) rows.push(el('div', { class: 'p-warn', text: it.status === 'a' ? 'Form in this verse not verified.' : 'Not matched in this verse; dictionary data only.' }));
    }
    rows.push(el('div', { class: 'p-k', style: 'margin-top:.35rem', text: 'Click for the full word study.' }));
  }
  p.replaceChildren(...rows);
  place(anchor);
}

function place(anchor) {
  const p = pop();
  const r = anchor.getBoundingClientRect();
  const w = p.offsetWidth;
  const h = p.offsetHeight;
  const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
  let top = r.bottom + 8;
  if (top + h > window.innerHeight - 8 && r.top - 8 - h >= 8) top = r.top - 8 - h;
  p.style.left = `${left}px`;
  p.style.top = `${top}px`;
}

// ---------- Helpers ----------

const HEAD = {
  N: 'Noun', V: 'Verb', A: 'Adjective', ADV: 'Adverb', Adv: 'Adverb', PREP: 'Preposition', Prep: 'Preposition',
  CONJ: 'Conjunction', Conj: 'Conjunction', PRT: 'Particle', Part: 'Particle', INJ: 'Interjection', Intj: 'Interjection',
  COND: 'Conditional particle', Cond: 'Conditional particle', T: 'Article', D: 'Demonstrative pronoun', DemP: 'Demonstrative pronoun',
  P: 'Personal pronoun', PerP: 'Personal pronoun', RelP: 'Relative pronoun', R: 'Relative pronoun', IndP: 'Indefinite pronoun',
  X: 'Indefinite pronoun', Intg: 'Interrogative', I: 'Interrogative pronoun', Q: 'Correlative pronoun', K: 'Correlative pronoun',
  F: 'Reflexive pronoun', S: 'Possessive pronoun', C: 'Reciprocal pronoun', Neg: 'Negative particle',
};
const SUB = { 'PRT-N': 'Negative particle', 'PRT-I': 'Interrogative particle', 'N-LI': 'Letter', 'A-NUI': 'Number (indeclinable)', 'ADV-C': 'Adverb, comparative', 'ADV-S': 'Adverb, superlative', 'ADV-I': 'Interrogative adverb', 'ADV-N': 'Negative adverb', 'CONJ-N': 'Negative conjunction' };
const GENDER = { M: 'masculine', F: 'feminine', 'M/F': 'masculine or feminine', 'M/N': 'masculine or neuter' };
const NAME_KIND = { P: 'person', L: 'place', T: 'title or thing', PG: 'people group', LG: 'people of a place', TG: 'people group' };

function onePos(code) {
  const i = code.indexOf(':');
  if (i < 0) return '';
  const lang = code.slice(0, i);
  const rest = code.slice(i + 1);
  if (!rest) return '';
  if (lang === 'N') {
    const [, g = '', kind = ''] = rest.split('-');
    const bits = [NAME_KIND[kind], GENDER[g]].filter(Boolean);
    return `Proper name${bits.length ? ` (${bits.join(', ')})` : ''}`;
  }
  if (SUB[rest]) return SUB[rest];
  const [head, g] = rest.split(/-(.*)/s);
  const name = HEAD[head] || head;
  if (head === 'N' && g) return `${name}, ${g === 'N' ? 'neuter' : GENDER[g] || g}`;
  if (head === 'A' && g && GENDER[g]) return `${name}, ${GENDER[g]}`;
  return name;
}
// "H:N-M" -> "Noun, masculine"; "N:N-M-P" -> "Proper name (person, masculine)"
export function posName(code) {
  if (!code) return '';
  // "A / B" = either; "A + B" = a combined word.
  return [...new Set(code.split(/\s*\/\s*(?=[A-Z]+:)/).map((alt) => alt.split(/\s*\+\s*(?=[A-Z]+:)/).map(onePos).filter(Boolean).join(' + ')).filter(Boolean))].join(' or ');
}

// The verse-specific sense, from STEPBible only.
function contextSense(it) {
  if (!it.tok || it.status === 'a' || it.status === 'n') return '';
  if (it.lang === 'G') return it.tok[6] || '';
  if (it.entry && it.entries.length > 1 && it.entry.dStrong === it.tok[2]) return it.entry.gloss;
  return '';
}

export function section(title, ...children) {
  return el('section', { class: 'sec' }, el('h3', {}, title), ...children);
}
const src = (text) => el('div', { class: 'src', text: `Source: ${text}` });

function idButton(id, label) {
  return el('button', { type: 'button', class: 'btn-link sid', text: label || id, onclick: () => app.openLexicon(id) });
}

export function defBlock(runs) {
  const box = el('div', { class: 'def' }, richText(runs, (e, ref) => { e.preventDefault(); app.go(ref); }));
  const wrap = el('div', {}, box);
  requestAnimationFrame(() => {
    if (box.scrollHeight > 230) {
      box.classList.add('clamp');
      const more = el('button', { type: 'button', class: 'btn-link small', text: 'Show full definition' });
      more.addEventListener('click', () => { box.classList.toggle('clamp'); more.textContent = box.classList.contains('clamp') ? 'Show full definition' : 'Show less'; });
      wrap.append(more);
    }
  });
  return wrap;
}

async function grammarRows(it) {
  const rows = [];
  if (it.lang === 'G') {
    const codes = [];
    if (it.robinson) codes.push([it.robinson, 'CrossWire KJV (Robinson parsing of the Textus Receptus)']);
    if (it.tok && it.status !== 'a' && it.tok[3] && it.tok[3] !== it.robinson) codes.push([it.tok[3], 'STEPBible TAGNT']);
    for (const [code, from] of codes) {
      const d = await data.describeGrammar(code, 'G');
      rows.push(el('div', { class: 'gram' }, el('code', { text: code }), ' ', prettyGrammar(d[0]?.text) || 'No description available', el('span', { class: 'muted small', text: ` (${from})` })));
    }
  } else if (it.tok && it.status !== 'a') {
    const parts = await data.describeGrammar(it.tok[3], it.tok[5]);
    const forms = it.tok[0].split('/');
    const gloss = it.tok[4].split('/');
    parts.forEach((p, i) => rows.push(el('div', { class: 'gram' },
      el('span', { class: `script ${it.lang}`, style: 'font-family:var(--hebrew-font);font-size:1.1rem', text: forms[i] || '' }), ' ',
      el('em', { text: (gloss[i] || '').trim() }), ' — ', prettyGrammar(p.text) || p.code, ' ', el('code', { text: p.code }))));
    if (rows.length) rows.push(src('STEPBible TAHOT; grammar codes explained by STEPBible TEHMC'));
  }
  if (it.cands && it.cands.length) {
    rows.push(el('p', { class: 'small muted', text: `Forms of this word in the verse: ${it.cands.map((c) => `${clean(c[0])} (${c[1]}, ${c[3]})`).join('; ')}` }));
  }
  return rows;
}

const prettyGrammar = (t) => (t || '').replace(/Function=/, '').replace(/\s*;\s*/g, ' · ').replace(/(\w+)=/g, '').trim();

// ---------- Study panel ----------

export async function renderWord(root, key, ti) {
  root.replaceChildren(el('p', { class: 'loading', text: 'Loading word study…' }));
  let m;
  try { m = await wordModel(key, ti); } catch (err) {
    root.replaceChildren(el('div', { class: 'error-box' }, err.message,
      el('button', { type: 'button', class: 'btn', text: 'Try again', onclick: () => renderWord(root, key, ti) })));
    return;
  }
  if (!m) { root.replaceChildren(el('p', { class: 'empty', text: 'That word was not found.' })); return; }

  const head = el('div', { class: 'word-head' },
    el('div', { class: 'small muted', text: 'English (KJV)' }),
    el('div', { class: 'eng', text: m.english }),
    el('div', { class: 'ref' }, el('a', { href: `#/${key.split('.').join('/')}`, text: data.formatRef(key) })));
  const parts = [head];

  if (m.li < 0) {
    parts.push(el('div', { class: 'status warn', text: m.flags & 1
      ? 'This word is in italics: it was supplied by the KJV translators to make the English read naturally. There is no corresponding word in the Hebrew or Greek.'
      : 'The source data does not link this English word to an original-language word. Often it translates part of a neighbouring word (a Hebrew prefix or suffix, or a Greek ending).' }));
    if (m.flags & 8) parts.push(await correctionNote(m));
    parts.push(el('div', { class: 'actions' }, el('button', { type: 'button', class: 'btn', text: 'Open verse tools', onclick: () => app.openVerse(key) })));
    root.replaceChildren(...parts);
    return;
  }

  if (m.items.length > 1) {
    parts.push(el('p', { class: 'small muted', text: `This English phrase is linked to ${m.items.length} original-language words: ${m.items.map((i) => i.id).join(', ')}.` }));
  }

  for (const it of m.items) {
    const block = el('div', {});
    const verseForm = it.tok && it.status !== 'a';
    const form = verseForm ? clean(it.tok[0]) : (it.lang === 'G' && it.greek ? it.greek : it.entry?.lemma || '');
    const facts = el('dl', { class: 'facts' });
    const fact = (k, v) => { if (v) facts.append(el('dt', { text: k }), el('dd', {}, v)); };
    fact('Language', LANG[it.lang]);
    if (verseForm) fact('Form in this verse', el('span', { text: form }));
    else if (it.lang === 'G' && it.greek) fact('Greek (CrossWire TR)', el('span', { text: form }));
    if (verseForm) fact('Transliteration', it.tok[1]);
    if (it.entry) {
      fact('Dictionary form', `${it.entry.lemma} (${it.entry.translit})`);
      fact('Part of speech', posName(it.entry.pos));
    }
    fact("Strong's number", idButton(it.id));
    if (verseForm && it.lang !== 'G') fact('Pronunciation', stress(it.tok[1]));
    const st = STATUS[it.status];
    block.append(el('div', { class: 'orig' },
      el('div', { class: `script ${it.lang}`, lang: it.lang === 'G' ? 'grc' : 'hbo', text: form }),
      facts,
      el('div', { class: `status ${st.ok ? 'ok' : 'warn'}`, text: st.text })));

    // Grammar for this occurrence
    const gram = await grammarRows(it);
    const gramNote = it.status === 'a' || (it.status === 'n' && it.lang !== 'G')
      ? [el('p', { class: 'small muted', text: 'Not available for this occurrence (see the note above).' })] : [];
    block.append(section('Grammar in this verse', ...gramNote, ...(gram.length || gramNote.length ? gram : [el('p', { class: 'small muted', text: 'No grammar data.' })])));

    // Lexical meaning
    if (it.entries.length) {
      const senses = it.entries.map((e) => el('div', { class: `sense${it.tok && e.dStrong === it.tok[2] && it.status !== 'a' ? ' here' : ''}` },
        el('strong', { text: e.gloss }), el('span', { class: 'tag', text: e.dStrong }),
        it.tok && e.dStrong === it.tok[2] && it.status !== 'a' && it.entries.length > 1 ? el('span', { class: 'tag', text: 'sense in this verse' }) : null));
      block.append(section('Lexical meaning (what the word generally means)',
        el('p', {}, el('strong', { text: it.entry?.gloss || '' }), it.entry ? ` — ${posName(it.entry.pos)}` : ''),
        it.entry ? defBlock(it.entry.def) : null,
        it.entries.length > 1 ? el('div', {}, el('p', { class: 'small muted', text: 'STEPBible distinguishes these senses:' }), ...senses) : null,
        src(it.lang === 'G' ? 'STEPBible TBESG (based on Abbott-Smith), CC BY 4.0' : 'STEPBible TBESH (abridged Brown-Driver-Briggs), CC BY 4.0')));
    } else {
      block.append(section('Lexical meaning', el('p', { class: 'small muted', text: `No lexicon entry for ${it.id} in the data.` })));
    }

    // Contextual meaning
    const sense = contextSense(it);
    const ctx = [];
    if (sense) {
      ctx.push(el('p', {}, 'Sense in this verse: ', el('strong', { text: sense })));
      if (it.tok && it.tok[4]) ctx.push(el('p', { class: 'small' }, 'Word-for-word gloss: ', el('em', { text: it.tok[4].replace(/\//g, ' ') })));
      ctx.push(src(it.lang === 'G' ? 'STEPBible TAGNT context gloss' : 'STEPBible TAHOT sense choice (disambiguated Strong\'s number)'));
    } else if (verseForm && it.tok[4]) {
      ctx.push(el('p', { class: 'small' }, 'Word-for-word gloss in this verse: ', el('em', { text: it.tok[4].replace(/\//g, ' ') })));
      ctx.push(el('p', { class: 'small muted', text: 'The lexicon lists one sense for this word, so no separate verse-specific sense is recorded.' }));
      ctx.push(src('STEPBible'));
    } else {
      ctx.push(el('p', { class: 'small muted', text: 'No verified verse-specific meaning is available for this occurrence.' }));
    }
    block.append(section('Contextual meaning (what it means in this verse)', ...ctx));

    block.append(section('Theological interpretation',
      el('p', { class: 'small muted', text: 'Not provided. This app shows only lexical and grammatical data from the cited sources. How different traditions interpret the word is outside that data, and is left to the reader and to dedicated commentaries.' })));

    // KJV renderings (in place of synonyms)
    if (it.num && it.num.r.length) {
      block.append(section(`Other KJV renderings of ${it.id}`,
        el('p', { class: 'small muted', text: 'English words the KJV uses for this original word, counted from the linked text. These stand in for synonyms: no openly licensed synonym list for Bible words exists.' }),
        el('div', { class: 'renderings' }, ...it.num.r.slice(0, 24).map(([w, n]) => el('span', { text: `${w} (${n})` }))),
        src('counted from the CrossWire KJV links')));
    }

    // Root and related words
    block.append(await rootSection(it.id));

    // Occurrences
    if (it.num) block.append(occurrenceSection(it.id, it.num, key));

    const saveBtn = el('button', { type: 'button', class: 'btn', text: 'Save word study' });
    saveBtn.addEventListener('click', () => {
      store.update((s) => s.studies.unshift({ id: store.newId(), ref: key, ti, word: m.english, strongs: m.items.map((i) => i.id), at: Date.now() }));
      toast('Word study saved');
      app.refresh();
    });
    parts.push(block);
    if (it === m.items[m.items.length - 1]) {
      parts.push(el('div', { class: 'actions' }, saveBtn,
        el('button', { type: 'button', class: 'btn', text: 'Add to collection', onclick: () => {
          const id = store.newId();
          store.update((s) => s.studies.unshift({ id, ref: key, ti, word: m.english, strongs: m.items.map((i) => i.id), at: Date.now() }));
          actions.collectionDialog({ type: 'study', id }, 'this word study');
        } }),
        el('button', { type: 'button', class: 'btn', text: 'Verse tools', onclick: () => app.openVerse(key) })));
    }
  }
  if (m.flags & 8) parts.push(await correctionNote(m));
  root.replaceChildren(...parts);
}

async function correctionNote(m) {
  const list = await data.corrections();
  const items = (m.v.c || []).map((i) => list[i]);
  return section('Text correction',
    el('p', { class: 'small', text: 'This word differs from the CrossWire source text. It was corrected using other KJV copies:' }),
    ...items.map((c) => el('p', { class: 'small' }, c.insert ? `Inserted "${c.insert}"` : `${c.from} → ${c.to}`, el('span', { class: 'muted', text: ` (${c.evidence.join(', ')})` }))),
    el('a', { href: '#/corrections', text: 'All corrections' }));
}

export async function rootSection(id) {
  const info = await data.strongsInfo(id).catch(() => null);
  if (!info) return section('Root and related words', el('p', { class: 'small muted', text: 'No derivation recorded.' }));
  const body = [];
  if (info.derivation) {
    const frag = el('p', { class: 'small' });
    for (const part of info.derivation.split(/([HG]\d+)/)) {
      if (/^[HG]\d+$/.test(part)) frag.append(idButton(part));
      else frag.append(part);
    }
    body.push(el('p', { class: 'small muted', text: 'Derivation (Strong\'s):' }), frag);
  }
  if (info.pron) body.push(el('p', { class: 'small' }, 'Pronunciation (Strong\'s): ', el('strong', { text: info.pron })));
  if (info.roots.length) body.push(el('p', { class: 'small' }, 'Comes from: ', ...info.roots.flatMap((r, i) => [i ? ', ' : '', idButton(r)])));
  if (info.derived.length) {
    body.push(el('p', { class: 'small' }, `Words derived from it (${info.derived.length}): `,
      ...info.derived.slice(0, 30).flatMap((r, i) => [i ? ', ' : '', idButton(r)]),
      info.derived.length > 30 ? ' …' : ''));
  }
  body.push(src('Strong\'s dictionaries, Open Scriptures digital edition, CC BY-SA'));
  return section('Root and related words', ...body);
}

export function occurrenceSection(id, num, currentKey) {
  const list = el('ol', { class: 'list occ' });
  const det = el('details', {}, el('summary', { text: `Show verses (${num.v.toLocaleString()})` }), list);
  let loaded = false;
  let shown = 0;
  let idxs = [];
  let texts = null;
  const more = el('button', { type: 'button', class: 'btn-link small', text: 'Show more' });
  const showMore = () => {
    const next = idxs.slice(shown, shown + 40);
    for (const i of next) {
      const k = data.keyOfIndex(i);
      list.append(el('li', {}, el('a', { href: `#/${k.split('.').join('/')}` },
        el('span', { class: 'r', text: data.formatRef(k) }), k === currentKey ? el('span', { class: 'tag', text: 'this verse' }) : '', ' ',
        el('span', { class: 'muted', text: texts ? texts[i].slice(0, 140) : '' }))));
    }
    shown += next.length;
    more.hidden = shown >= idxs.length;
  };
  more.addEventListener('click', showMore);
  det.append(more);
  more.hidden = true;
  det.addEventListener('toggle', async () => {
    if (!det.open || loaded) return;
    loaded = true;
    list.replaceChildren(el('li', { class: 'muted', text: 'Loading…' }));
    try {
      [idxs, texts] = await Promise.all([data.concordance(id), data.searchText()]);
      list.replaceChildren();
      showMore();
    } catch (err) {
      loaded = false;
      list.replaceChildren(el('li', { text: err.message }));
    }
  });
  return section('Occurrences in the KJV',
    el('p', { class: 'small', text: `${id} is linked ${plural(num.n, 'time')} in ${plural(num.v, 'verse')}.` }),
    det, src('counted from the CrossWire KJV links'));
}

// ---------- Verse panel ----------

export async function renderVerse(root, key) {
  root.replaceChildren(el('p', { class: 'loading', text: 'Loading verse…' }));
  let v;
  try { v = await data.verse(key); } catch (err) {
    root.replaceChildren(el('div', { class: 'error-box' }, err.message));
    return;
  }
  const s = store.get();
  const parts = [
    el('div', { class: 'word-head' }, el('div', { class: 'eng', text: data.formatRef(key) }),
      el('p', { style: 'font-family:var(--serif);margin:.4rem 0 0', text: data.verseTokensText(v) })),
  ];
  const bm = el('button', { type: 'button', class: 'btn', text: s.bookmarks[key] ? 'Remove bookmark' : 'Bookmark', onclick: () => { actions.toggleBookmark(key); renderVerse(root, key); } });
  parts.push(el('div', { class: 'actions' }, bm,
    el('button', { type: 'button', class: 'btn', text: s.notes[key] ? 'Edit note' : 'Add note', onclick: () => actions.noteDialog(key) }),
    el('button', { type: 'button', class: 'btn', text: 'Copy', onclick: () => actions.copyVerse(key) }),
    el('button', { type: 'button', class: 'btn', text: 'Share', onclick: () => actions.shareVerse(key) }),
    el('button', { type: 'button', class: 'btn', text: 'Compare', onclick: () => actions.addToCompare(key) }),
    el('button', { type: 'button', class: 'btn', text: 'Add to collection', onclick: () => actions.collectionDialog({ type: 'verse', ref: key }, data.formatRef(key)) })));
  parts.push(section('Highlight', actions.highlightPicker(key, () => renderVerse(root, key))));
  if (s.notes[key]) parts.push(section('Your note', el('p', { style: 'white-space:pre-wrap', text: s.notes[key].text })));

  // Interlinear
  const il = el('div', { class: `interlinear${v.o[0] && v.o[0][5] !== 'G' ? ' rtl' : ''}` },
    ...v.o.map((o) => el('div', { class: `il ${o[5]}`, title: `${o[2]} ${o[3]}` },
      el('span', { class: 'f', text: clean(o[0]) }), el('span', { text: o[1] }), el('span', { text: o[4].replace(/\//g, ' ') }))));
  parts.push(section(`Original text (${v.o.length ? LANG[v.o[0][5]] : 'not available'})`,
    v.o.length ? il : el('p', { class: 'small muted', text: 'STEPBible has no tokens under this verse number (a known numbering difference).' }),
    v.o.some((o) => o[5] === 'A') ? el('p', { class: 'small', text: 'Dashed outline: Aramaic.' }) : null,
    src(v.o[0] && v.o[0][5] === 'G' ? 'STEPBible TAGNT, words in the Textus Receptus' : 'STEPBible TAHOT (Leningrad Codex)')));

  // Commentaries
  parts.push(await commentarySection(key));

  // Cross references
  const xsec = section('Cross references', el('p', { class: 'loading', text: 'Loading…' }));
  parts.push(xsec);
  if (v.c) parts.push(await correctionNote({ v }));
  root.replaceChildren(...parts);

  try {
    const [refs, texts] = await Promise.all([data.crossRefs(key), data.searchText()]);
    const list = el('ol', { class: 'list occ' });
    const render = (n) => {
      list.replaceChildren(...refs.slice(0, n).map((r) => {
        const k = data.keyOfIndex(r.from);
        const end = r.to !== null ? data.keyOfIndex(r.to) : null;
        return el('li', {}, el('a', { href: `#/${k.split('.').join('/')}` },
          el('span', { class: 'r', text: data.formatRef(k, end) }), ' ', el('span', { class: 'muted', text: texts[r.from].slice(0, 150) })));
      }));
    };
    render(15);
    const body = refs.length ? [list] : [el('p', { class: 'small muted', text: 'None recorded for this verse.' })];
    if (refs.length > 15) {
      const all = el('button', { type: 'button', class: 'btn-link small', text: `Show all ${refs.length}` });
      all.addEventListener('click', () => { render(refs.length); all.remove(); });
      body.push(all);
    }
    body.push(src('OpenBible.info (CC BY), mainly Treasury of Scripture Knowledge; ranked by reader votes'));
    xsec.replaceChildren(el('h3', {}, 'Cross references'), ...body);
  } catch (err) {
    xsec.replaceChildren(el('h3', {}, 'Cross references'), el('p', { class: 'small', text: err.message }));
  }
}
