// Shared hooks between modules. main.js fills these in at start-up.
export const app = {
  go: () => {},            // go(key | {book, chapter, verse})
  openWord: () => {},      // openWord(key, tokenIndex)
  openVerse: () => {},     // openVerse(key)
  openLexicon: () => {},   // openLexicon(strongsOrDStrong)
  refresh: () => {},       // re-render reader marks and side lists
  closeOverlays: () => {},
  setFont: () => {},       // setFont(deltaPx)
  toggleTheme: () => {},
};
