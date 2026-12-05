// The 66 books in canonical order.
// id = OSIS code (used as the stable book id everywhere in the app),
// step = STEPBible code, extra = additional names accepted in search.

export const BOOKS = [
  ['Gen', 'Genesis', 'Gen', 'Ge Gn'], ['Exod', 'Exodus', 'Exo', 'Ex Exo'],
  ['Lev', 'Leviticus', 'Lev', 'Le Lv'], ['Num', 'Numbers', 'Num', 'Nu Nm Nb'],
  ['Deut', 'Deuteronomy', 'Deu', 'Dt De'], ['Josh', 'Joshua', 'Jos', 'Jsh'],
  ['Judg', 'Judges', 'Jdg', 'Jg Jdgs'], ['Ruth', 'Ruth', 'Rut', 'Ru Rth'],
  ['1Sam', '1 Samuel', '1Sa', '1S 1Sm'], ['2Sam', '2 Samuel', '2Sa', '2S 2Sm'],
  ['1Kgs', '1 Kings', '1Ki', '1K 1Kin'], ['2Kgs', '2 Kings', '2Ki', '2K 2Kin'],
  ['1Chr', '1 Chronicles', '1Ch', '1Chron'], ['2Chr', '2 Chronicles', '2Ch', '2Chron'],
  ['Ezra', 'Ezra', 'Ezr', 'Ezr'], ['Neh', 'Nehemiah', 'Neh', 'Ne'],
  ['Esth', 'Esther', 'Est', 'Es'], ['Job', 'Job', 'Job', 'Jb'],
  ['Ps', 'Psalms', 'Psa', 'Psalm Pss Psm Pslm'], ['Prov', 'Proverbs', 'Pro', 'Pr Prv'],
  ['Eccl', 'Ecclesiastes', 'Ecc', 'Ec Qoh'], ['Song', 'Song of Solomon', 'Sng', 'SS SoS Songofsongs Canticles'],
  ['Isa', 'Isaiah', 'Isa', 'Is'], ['Jer', 'Jeremiah', 'Jer', 'Je Jr'],
  ['Lam', 'Lamentations', 'Lam', 'La'], ['Ezek', 'Ezekiel', 'Ezk', 'Eze Ezk'],
  ['Dan', 'Daniel', 'Dan', 'Da Dn'], ['Hos', 'Hosea', 'Hos', 'Ho'],
  ['Joel', 'Joel', 'Jol', 'Jl'], ['Amos', 'Amos', 'Amo', 'Am'],
  ['Obad', 'Obadiah', 'Oba', 'Ob'], ['Jonah', 'Jonah', 'Jon', 'Jnh'],
  ['Mic', 'Micah', 'Mic', 'Mi'], ['Nah', 'Nahum', 'Nam', 'Na'],
  ['Hab', 'Habakkuk', 'Hab', 'Hb'], ['Zeph', 'Zephaniah', 'Zep', 'Zp'],
  ['Hag', 'Haggai', 'Hag', 'Hg'], ['Zech', 'Zechariah', 'Zec', 'Zc'],
  ['Mal', 'Malachi', 'Mal', 'Ml'],
  ['Matt', 'Matthew', 'Mat', 'Mt'], ['Mark', 'Mark', 'Mrk', 'Mk Mr'],
  ['Luke', 'Luke', 'Luk', 'Lk Lu'], ['John', 'John', 'Jhn', 'Jn Joh'],
  ['Acts', 'Acts', 'Act', 'Ac'], ['Rom', 'Romans', 'Rom', 'Ro Rm'],
  ['1Cor', '1 Corinthians', '1Co', '1Co'], ['2Cor', '2 Corinthians', '2Co', '2Co'],
  ['Gal', 'Galatians', 'Gal', 'Ga'], ['Eph', 'Ephesians', 'Eph', 'Ep'],
  ['Phil', 'Philippians', 'Php', 'Php Pp'], ['Col', 'Colossians', 'Col', 'Co'],
  ['1Thess', '1 Thessalonians', '1Th', '1Th 1Thes'], ['2Thess', '2 Thessalonians', '2Th', '2Th 2Thes'],
  ['1Tim', '1 Timothy', '1Ti', '1Ti 1Tm'], ['2Tim', '2 Timothy', '2Ti', '2Ti 2Tm'],
  ['Titus', 'Titus', 'Tit', 'Ti'], ['Phlm', 'Philemon', 'Phm', 'Philem Phm'],
  ['Heb', 'Hebrews', 'Heb', 'He'], ['Jas', 'James', 'Jas', 'Jm Jam'],
  ['1Pet', '1 Peter', '1Pe', '1Pe 1Pt'], ['2Pet', '2 Peter', '2Pe', '2Pe 2Pt'],
  ['1John', '1 John', '1Jn', '1Jn 1Jo 1Jhn'], ['2John', '2 John', '2Jn', '2Jn 2Jo 2Jhn'],
  ['3John', '3 John', '3Jn', '3Jn 3Jo 3Jhn'], ['Jude', 'Jude', 'Jud', 'Jud Jde'],
  ['Rev', 'Revelation', 'Rev', 'Re Rv Revelations Apocalypse'],
].map(([id, name, step, extra], i) => ({ id, name, step, testament: i < 39 ? 'OT' : 'NT', extra: extra.split(' ') }));

export const BY_ID = Object.fromEntries(BOOKS.map((b) => [b.id, b]));
export const BY_STEP = Object.fromEntries(BOOKS.map((b) => [b.step, b]));

// Lower-case, no spaces or dots. "1 Samuel" -> "1samuel".
export const aliasKey = (s) => s.toLowerCase().replace(/[\s.]/g, '');

export function aliasesFor(b) {
  const set = new Set([b.id, b.name, b.step, ...b.extra].map(aliasKey));
  const m = b.name.match(/^([123]) (.+)$/);
  if (m) {
    const roman = ['i', 'ii', 'iii'][+m[1] - 1];
    const ordinal = ['first', 'second', 'third'][+m[1] - 1];
    for (const a of [...set]) {
      if (a.startsWith(m[1])) {
        set.add(roman + a.slice(1));
        set.add(ordinal + a.slice(1));
      }
    }
  }
  return [...set];
}
