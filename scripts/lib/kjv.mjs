// CrossWire KJV (OSIS) -> verses of display tokens plus links to Strong's numbers.
//
// Token: plain string (unlinked, no formatting) or [text, linkIndex, flags]
//   linkIndex -1 = no original-language link in the source
//   flags: 1 = supplied by the translators (italic), 2 = divine name (LORD),
//          4 = Psalm title, 8 = word corrected (see corrections.json)
// Link: { s: ["H7225"], f?: [Greek form], m?: [Robinson code] }

import { decodeEntities, strongId } from './util.mjs';

const TOKEN = /<[^>]+>|[^<]+/g;
const ATTR = /([\w.:]+)="([^"]*)"/g;

function attrs(tag) {
  const a = {};
  for (const m of tag.matchAll(ATTR)) a[m[1]] = m[2];
  return a;
}

// Parse one OSIS fragment into runs of text with their link and formatting.
function parseFragment(xml, links, extraFlags = 0) {
  const runs = [];
  const stack = [];
  let noteDepth = 0;
  let curLink = -1;
  for (const tok of xml.match(TOKEN) || []) {
    if (tok.startsWith('<')) {
      if (tok.startsWith('<!--')) continue;
      const close = tok.startsWith('</');
      const selfClose = tok.endsWith('/>');
      const name = /^<\/?\s*([\w:]+)/.exec(tok)[1];
      if (name === 'note') {
        if (close) noteDepth--;
        else if (!selfClose) noteDepth++;
        continue;
      }
      if (noteDepth) continue;
      if (selfClose) continue; // milestones, empty Greek <w/> not rendered in English
      if (close) {
        const top = stack.pop();
        if (top && top.name === 'w') curLink = -1;
        continue;
      }
      const a = attrs(tok);
      stack.push({ name, a });
      if (name === 'w') {
        const lemmas = (a.lemma || '').split(/\s+/);
        const s = lemmas.filter((l) => l.startsWith('strong:')).map((l) => strongId(l.slice(7))).filter(Boolean);
        if (s.length) {
          const link = { s };
          const greek = lemmas.filter((l) => l.startsWith('lemma.TR:')).map((l) => l.slice(9));
          const morph = (a.morph || '').split(/\s+/).filter((x) => x.startsWith('robinson:')).map((x) => x.slice(9));
          if (greek.length) link.f = greek;
          if (morph.length) link.m = morph;
          links.push(link);
          curLink = links.length - 1;
        }
      }
      continue;
    }
    if (noteDepth) continue;
    let text = decodeEntities(tok);
    const names = stack.map((x) => x.name);
    let flags = extraFlags;
    if (names.includes('divineName')) { text = text.toUpperCase(); flags |= 2; }
    if (stack.some((x) => x.name === 'transChange' && x.a.type === 'added')) flags |= 1;
    runs.push({ text, link: curLink, flags });
  }
  return runs;
}

// Split runs into whitespace-separated tokens. Punctuation stays attached to
// its word; the token takes the link and flags of its first letter.
function tokenize(runs, out) {
  let cur = null;
  const flush = () => {
    if (cur && cur.text) {
      out.push(cur.link < 0 && !cur.flags ? cur.text : [cur.text, cur.link, cur.flags]);
    }
    cur = null;
  };
  for (const r of runs) {
    const parts = r.text.split(/(\s+)/);
    for (const p of parts) {
      if (!p) continue;
      if (/^\s+$/.test(p)) { flush(); continue; }
      if (!cur) cur = { text: '', link: -1, flags: 0, lettered: false };
      cur.text += p;
      if (!cur.lettered && /[A-Za-zæÆ]/.test(p)) {
        cur.link = r.link;
        cur.flags = r.flags;
        cur.lettered = true;
      } else if (!cur.lettered) {
        cur.flags |= r.flags & 4;
      }
    }
  }
  flush();
  return out;
}

export function parseKjv(xml) {
  const verses = new Map(); // "Gen.1.1" -> { w, l }
  // Canonical titles printed before a verse: Psalm titles and the Psalm 119
  // acrostic headings ("א ALEPH."). They are kept with the verse they precede.
  const titleRe = /<title type="(?:psalm|acrostic)" canonical="true">([\s\S]*?)<\/title>\s*<verse osisID="([^"]+)"/g;
  const titles = new Map();
  for (const m of xml.matchAll(titleRe)) titles.set(m[2], m[1]);

  const verseRe = /<verse osisID="([^"]+)" sID="[^"]+"\/>([\s\S]*?)<verse eID="\1"\/>/g;
  for (const m of xml.matchAll(verseRe)) {
    const ref = m[1];
    const links = [];
    const tokens = [];
    if (titles.has(ref)) tokenize(parseFragment(titles.get(ref), links, 4), tokens);
    tokenize(parseFragment(m[2], links), tokens);
    verses.set(ref, { w: tokens, l: links });
  }
  return verses;
}

export const tokenText = (t) => (typeof t === 'string' ? t : t[0]);
export const tokenFlags = (t) => (typeof t === 'string' ? 0 : t[2]);
export const tokenLink = (t) => (typeof t === 'string' ? -1 : t[1]);
export const lettersOf = (s) => s.replace(/[^A-Za-zæÆ'’–-]/g, '');

// Apply the reviewed corrections. Every correction must find exactly what it
// expects, otherwise the build stops: the source changed and needs review.
export function applyCorrections(verses, corrections) {
  corrections.forEach((c, idx) => {
    const v = verses.get(c.verse);
    if (!v) throw new Error(`Correction ${idx}: no verse ${c.verse}`);
    if (c.insertAfter) {
      const i = v.w.findIndex((t) => tokenText(t) === c.insertAfter);
      if (i < 0) throw new Error(`Correction ${idx}: "${c.insertAfter}" not found in ${c.verse}`);
      v.w.splice(i + 1, 0, [c.insert, -1, 8]);
    } else {
      // Count occurrences of either spelling, so earlier corrections in the
      // same verse do not shift the count.
      const re = new RegExp(`(?<![A-Za-zæÆ])(?:${c.from}|${c.to})(?![A-Za-zæÆ])`, 'g');
      let seen = 0;
      let done = false;
      for (let i = 0; i < v.w.length && !done; i++) {
        const t = v.w[i];
        const text = tokenText(t).replace(re, (match) => {
          seen++;
          if (seen === (c.occurrence || 1) && !done && match === c.from) { done = true; return c.to; }
          return match;
        });
        if (done) v.w[i] = [text, tokenLink(t), tokenFlags(t) | 8];
      }
      if (!done) throw new Error(`Correction ${idx}: "${c.from}" (#${c.occurrence}) not found in ${c.verse}`);
    }
    (v.c ??= []).push(idx);
  });
}

export const verseText = (v, { titles = true } = {}) =>
  v.w.filter((t) => titles || !(tokenFlags(t) & 4)).map(tokenText).join(' ');
export const titleText = (v) => v.w.filter((t) => tokenFlags(t) & 4).map(tokenText).join(' ');
