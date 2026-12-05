// Join CrossWire's English-to-Strong's links to STEPBible tokens.
//
// Each Strong's number in a link gets a status:
//   u  exactly one token in the verse has this number (NT: this Greek form)
//   l  the same word (same STEPBible dStrong, so same sense) occurs more than
//      once; if the occurrences differ in form or grammar, a lists them
//   g  several different occurrences; STEPBible's English gloss picks one
//   a  several different occurrences; not resolved (grammar not verified)
//   n  no token with this number in STEPBible's text of the verse
//
// Link fields added: x = token index per number (-1 if none), q = statuses,
// a = candidate token indexes for status "a".

import { num } from './util.mjs';
import { tokenFlags, tokenLink, tokenText } from './kjv.mjs';

const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'to', 'in', 'obj', 'that', 'he', 'it', 'his', 'is', 'was', 'be']);
const words_ = (s) => new Set((s.toLowerCase().match(/[a-z]+/g) || []).filter((w) => !STOP.has(w)));

function bareGreek(g) {
  return g.normalize('NFD').toLowerCase().replace(/\p{Mn}/gu, '').replace(/[^α-ως]/g, '').replace(/ς/g, 'σ');
}

export function alignVerse(verse, orig, { testament, titleRange }) {
  const stats = {};
  const bump = (k) => { stats[k] = (stats[k] || 0) + 1; };
  verse.l.forEach((link, li) => {
    const english = words_(verse.w.filter((t) => tokenLink(t) === li).map(tokenText).join(' '));
    const inTitle = verse.w.some((t) => tokenLink(t) === li && tokenFlags(t) & 4);
    const [from, to] = titleRange
      ? (inTitle ? [0, titleRange] : [titleRange, orig.length])
      : [0, orig.length];
    link.x = [];
    link.q = '';
    link.s.forEach((s, si) => {
      const n = num(s);
      let cands = [];
      for (let i = from; i < to; i++) {
        if (testament === 'OT' ? num(orig[i][2]) === n : (link.f && bareGreek(orig[i][0]) === bareGreek(link.f[si] || ''))) cands.push(i);
      }
      if (testament === 'NT' && cands.length > 1) {
        const exact = cands.filter((i) => num(orig[i][2]) === n);
        if (exact.length) cands = exact;
      }
      let status;
      let x = -1;
      if (cands.length === 0) status = 'n';
      else if (cands.length === 1) { status = 'u'; x = cands[0]; }
      else {
        const forms = new Set(cands.map((i) => `${orig[i][0].replace(/[^\p{L}\p{M}/]/gu, '')}|${orig[i][3]}`));
        const words = new Set(cands.map((i) => orig[i][2]));
        if (words.size === 1) {
          // Same word (and sense) every time; keep the options if form or grammar differ.
          status = 'l';
          x = cands[0];
          if (forms.size > 1) (link.a ??= [])[si] = cands;
        } else {
          const hits = cands.filter((i) => [...words_(orig[i][4])].some((w) => english.has(w)));
          if (hits.length === 1) { status = 'g'; x = hits[0]; }
          else { status = 'a'; (link.a ??= [])[si] = cands; }
        }
      }
      link.x.push(x);
      link.q += status;
      bump(status);
    });
  });
  return stats;
}
