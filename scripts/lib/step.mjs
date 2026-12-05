// STEPBible data (CC BY 4.0): TAHOT, TAGNT, TBESH, TBESG, TEHMC, TEGMC.

import { BY_STEP } from './books.mjs';
import { num } from './util.mjs';

const ROW = /^([1-3A-Za-z][a-z0-9A-Z]{2})\.(\d+)\.(\d+)(?:\([\d.]+\))?#(\d+)=(\S*)/;

// Original-language token, stored per verse:
//   [form, transliteration, dStrong, grammar, gloss, lang, sense]
//   form: Hebrew/Greek as in the verse ("/" separates Hebrew prefixes and suffixes)
//   dStrong: STEPBible disambiguated Strong's of the main word ("H7225G")
//   lang: "H" Hebrew, "A" Aramaic, "G" Greek
//   sense: Greek context gloss from TAGNT (Hebrew sense comes from the dStrong)

export function parseTahot(text, verses = new Map()) {
  for (const line of text.split('\n')) {
    const m = ROW.exec(line);
    if (!m) continue;
    const c = line.split('\t');
    const book = BY_STEP[m[1]];
    if (!book) continue;
    const key = `${book.id}.${+m[2]}.${+m[3]}`;
    const form = c[1].split('\\')[0];
    if (!form.trim()) continue; // empty Ketiv/Qere placeholder
    const core = /\{(H\d+[A-Za-z]?)\}/.exec(c[4]);
    const dStrong = core ? core[1] : (c[4].match(/H\d+[A-Za-z]?/g) || []).find((x) => num(x) < 9000) || '';
    const grammar = c[5].trim();
    const lang = grammar[0] === 'A' ? 'A' : 'H';
    const row = [form, c[2], dStrong, grammar, c[3].trim(), lang, ''];
    if (m[5] && m[5] !== 'L') row.push(m[5]); // Ketiv/Qere and other reading types
    if (!verses.has(key)) verses.set(key, []);
    verses.get(key).push(row);
  }
  return verses;
}

export function parseTagnt(text, verses = new Map()) {
  for (const line of text.split('\n')) {
    const m = ROW.exec(line);
    if (!m) continue;
    const c = line.split('\t');
    if (!c[5] || !c[5].split('+').includes('TR')) continue; // KJV follows the Textus Receptus
    const book = BY_STEP[m[1]];
    if (!book) continue;
    const key = `${book.id}.${+m[2]}.${+m[3]}`;
    const fm = /^(.*?)\s*\((.*)\)\s*$/.exec(c[1]) || [null, c[1], ''];
    const [dStrong, grammar = ''] = c[3].split(' + ')[0].split('=');
    const row = [fm[1].trim(), fm[2].trim(), dStrong.trim(), grammar.trim(), c[2].trim(), 'G', (c[9] || '').trim()];
    if (!verses.has(key)) verses.set(key, []);
    verses.get(key).push(row);
  }
  return verses;
}

// Brief lexicons. Entry key = dStrong ("H7225G"), value =
//   { base: "H7225", lemma, translit, pos, gloss, def (raw markup) }
export function parseLexicon(text, into = new Map()) {
  for (const line of text.split('\n')) {
    const c = line.split('\t');
    if (!/^[HG]\d{4}[A-Za-z]?$/.test(c[0]) || c.length < 8) continue;
    const dStrong = c[1].trim().split(/\s+/)[0];
    if (!/^[HG]\d+[A-Za-z]?$/.test(dStrong)) continue;
    if (into.has(dStrong)) continue;
    into.set(dStrong, {
      base: `${dStrong[0]}${num(dStrong)}`,
      lemma: c[3].trim(), translit: c[4].trim(), pos: c[5].trim(), gloss: c[6].trim(), def: c[7].trim(),
      variant: /a Meaning of/i.test(c[1]),
    });
  }
  return into;
}

// Morphology code tables: code -> description ("Function=Noun; Gender=Feminine; ...")
export function parseGrammarTable(text) {
  const map = new Map();
  for (const line of text.split('\n')) {
    const c = line.split('\t');
    if (c.length < 2 || !/^[A-Z][A-Za-z0-9-]*$/.test(c[0]) || !/Function\s*=/.test(c[1])) continue;
    if (!map.has(c[0])) map.set(c[0], c[1].replace(/\s*;\s*/g, '; ').replace(/\s*=\s*/g, '=').trim());
  }
  return map;
}

// STEPBible reference ("Mat.5.43", "2Ti.4.8") -> OSIS verse key, or null.
export function stepRef(ref) {
  const m = /^([1-3]?[A-Za-z]{2,3})\.(\d+)\.(\d+)/.exec(ref.trim());
  if (!m || !BY_STEP[m[1]]) return null;
  return `${BY_STEP[m[1]].id}.${+m[2]}.${+m[3]}`;
}
