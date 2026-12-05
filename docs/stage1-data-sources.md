# Stage 1: Data source verification

Date: 4 December 2026. Scope: read and compare data only. No app code was changed in this stage.

## Summary

1. **The dataset behind the current app alters Scripture.** It drops the untagged words at the end of 3,450 verses (11.1%). Genesis 1:9 is missing "and it was so". Psalm 3:1 is missing "against me." Two independent copies agree with the full wording in 3,396 and 3,410 of those verses. It also has no licence file. It must be replaced.
2. **Recommended base text and English-to-original links: CrossWire KJV 3.1.** It matches at least one independent copy word for word in 31,098 of 31,102 verses. The 4 exceptions are listed below. It links 93.3% of Old Testament words and 97.5% of New Testament words to Strong's numbers, and it grants use "for any purpose".
3. **Recommended original-language and lexicon data: STEPBible (CC BY 4.0).** It adds the Hebrew and Greek word as it appears in each verse, full grammar, Aramaic marking, part of speech, definitions, and the sense meant in each verse.
4. **Recommended cross-references: OpenBible.info (CC BY).** 344,799 links covering 94.4% of KJV verses.
5. **Some requirements have no verified data source.** English synonyms in the thesaurus sense, theological interpretation, and free-text contextual explanation. See "Gaps".

## Sources checked

| Source | Version checked | Licence as stated by the source | Use |
|---|---|---|---|
| CrossWire KJV (OSIS) | gitlab.com/crosswire-bible-society/kjv, commit `d490be7`, module 3.1, 26 Jul 2023 | Module notes: CrossWire "grants a general public license to use this text for any purpose". Config field: `DistributionLicense=GPL`. Notes also say rights to the base text are held by the Crown in the UK. | **Recommended** for KJV text and English-to-Strong's links |
| STEPBible Data (TAHOT, TAGNT, TBESH, TBESG) | github.com/STEPBible/STEPBible-Data, commit `5de0a47`, 2 Nov 2026 | README and every file name used: CC BY 4.0. Credit "STEP Bible" linked to www.STEPBible.org. An older STEPBible wiki page says CC BY-NC 3.0; the repository is newer and is the version used. | **Recommended** for Hebrew/Greek words, grammar, Aramaic, lexicon |
| OpenBible.info cross-references | a.openbible.info/data/cross-references.zip, file dated 30 Nov 2026 | CC BY | **Recommended** for cross-references |
| Open Scriptures Strong's dictionaries | github.com/openscriptures/strongs, commit `0acd2f2` | CC BY-SA | Currently used. **Recommend dropping** (see decision D4) |
| kaiserlik/kjv | github.com/kaiserlik/kjv, commit `323f79b` | No licence file. README says the data was web-scraped. | Currently used. **Must be dropped** |
| Project Gutenberg KJV (eBook 10) | gutenberg.pglaf.org mirror, fetched 4 Dec 2026 | Public domain (US) | Comparison only |
| thiagobodruk/bible `en_kjv.json` | github.com/thiagobodruk/bible, master | Not checked; comparison only | Comparison only |
| eBible.org eng-kjv | ebible.org | Public domain | Not independent: derived from CrossWire, so not used for comparison |
| Open Scriptures Hebrew Bible (morphhb) | commit `db6c5c9` | CC BY 4.0 | Not needed: TAHOT already builds on it |

On the CrossWire licence: a 2012 Open Scriptures thread records CrossWire honouring a third party's request not to use certain New Testament data. That data was the old New Testament tagging, which CrossWire later replaced with the KJV2003 Project and Maurice Robinson's Greek text. The current module states use "for any purpose". Risk is low but not zero, because the GPL field and the "any purpose" grant are two different statements.

## Check 1: KJV text

CrossWire was compared with three other copies: Project Gutenberg, thiagobodruk, and kaiserlik (the current app's source). All four have 31,102 verses with the same numbering. Words were compared after ignoring case, punctuation, hyphens in names, and the æ ligature. Those are listed separately below.

| Compared with | Identical | Punctuation only | Case only | Hyphen or æ only | Word differences |
|---|---|---|---|---|---|
| Gutenberg | 29,667 | 239 | 259 | 765 | 172 |
| thiagobodruk | 30,166 | 660 | 117 | 115 | 3, plus 41 where that copy has margin notes mixed into the verse |
| kaiserlik (current app) | 26,452 | 447 | 3 | 727 | 3,450 cut short, 23 other |

Result per verse:
- All four copies agree on the words: 27,444 verses.
- CrossWire agrees with Gutenberg or thiagobodruk: 3,654 more.
- CrossWire agrees with neither: **4 verses.**

| Verse | CrossWire | Gutenberg | thiagobodruk | Assessment |
|---|---|---|---|---|
| Genesis 25:4 | Abida | Abidah | Abidah | Likely CrossWire error |
| Joshua 19:2 | Beer–sheba, Sheba, | Beersheba, and Sheba, | Beer-sheba, or Sheba, | Likely CrossWire error: a word is missing. The two other copies disagree on which word. |
| 1 Corinthians 4:15 | instructors | instructers | instructers | Likely CrossWire modernisation |
| Exodus 32:29 | to day | today | (margin note mixed in) | Spelling only; not an error |

**Spelling conventions in CrossWire:**
- It replaces the æ ligature with "e" in 95 words across 85 verses: Cesar for Cæsar, Judea for Judæa, Galileans for Galilæans. The thiagobodruk copy keeps æ.
- It uses an en dash in hyphenated names ("Beer–sheba").

The spec says not to modernise the text silently, so decision D1 covers this.

**Gutenberg's 172 word differences** are mostly that edition's own modernisations ("anything" for "any thing", "today" for "to day", "cloak" for "cloke"). They don't show errors in CrossWire.

Every word-level difference is listed, verse by verse, in `stage1-text-differences.csv`.

Not done: comparison with a scan of a printed 1769 Oxford edition. The 4 verses above should be checked against one before corrections are applied.

## Check 2: English-to-original links

CrossWire wraps each English word or phrase in a link to one or more Strong's numbers ("In the beginning" → H7225, "the earth" → H776). Words the KJV translators supplied are marked as italics. Psalm titles are kept separately, above verse 1, as printed.

| | Old Testament | New Testament |
|---|---|---|
| English words | 611,079 | 180,393 |
| Inside a Strong's link | 570,409 (93.3%) | 175,876 (97.5%) |
| Supplied (italic) words | 22,884 | 4,209 |
| Not linked and not supplied | 17,816 (2.9%) | 308 (0.2%) |
| Verses where every non-supplied word is linked | 14,655 of 23,145 | 7,725 of 7,957 |
| Links carrying grammar | 71,345 of 227,196 (verbs only, Strong's tense codes) | 128,523 of 128,523 (full Robinson parsing) |

The unlinked Old Testament words are mostly pronouns and particles ("and", "that", "them", "him", "it"). These usually come from Hebrew prefixes and suffixes that the source did not link separately.

A phrase link counts all its words as linked. In "the heaven" → H8064, "the" counts as linked although it translates the Hebrew article. The coverage figures above are therefore upper bounds for single-word precision.

## Check 3: Joining CrossWire to STEPBible

CrossWire alone gives the Strong's number. The Hebrew grammar, Aramaic marking, and the form used in the verse come from STEPBible. The two have to be joined token by token. STEPBible uses English verse numbering, and every OT verse was found under the same reference. 8 NT verses were not found under the KJV reference: John 7:53, Romans 16:25 to 27, 2 Corinthians 13:13 to 14, and Philippians 1:16 to 17. These are known places where verse numbering differs between traditions. Not yet checked: whether STEPBible holds them under other numbers. Its versification file (TVTMS) maps these cases and will be used in stage 2.

**Old Testament (229,267 CrossWire links tested):**

| Result | Links | Share |
|---|---|---|
| Exactly one Hebrew token with that number in the verse | 185,641 | 81.0% |
| Several tokens, but all the same word (lexeme certain, grammar may differ) | 21,390 | 9.3% |
| Several tokens, resolved by STEPBible's English gloss | 5,211 | 2.3% |
| Several tokens, still ambiguous | 14,152 | 6.2% |
| No token with that number | 2,872 | 1.3% |

**New Testament (144,648 Greek words linked by CrossWire):** CrossWire records the actual Greek form of each word. Matching on that form:

| Result | Words | Share |
|---|---|---|
| Unique by Greek form and Strong's number | 110,269 | 76.2% |
| Unique by Greek form (Strong's numbering differs, e.g. older numbers for verb forms) | 4,208 | 2.9% |
| Same form repeated in the verse (same word, e.g. articles) | 24,265 | 16.8% |
| Form not found in STEPBible's Textus Receptus words | 5,906 | 4.1% |

New Testament grammar doesn't depend on the join, because CrossWire has full parsing on every New Testament link. Where both sources give a grammar code for a uniquely matched word, they agree on 82,665 of 91,373 (90.5%).

**Aramaic:** STEPBible marks 4,827 word tokens in 268 verses as Aramaic: Ezra 4 to 7, Jeremiah 10:11, and Daniel 2 to 7. CrossWire has no such marking.

**Sense in context:**
- **Hebrew:** STEPBible's numbering splits 1,500 words into separate senses. 46% of Hebrew tokens (140,562 of 305,649) name the sense meant in that verse; Genesis 1:1, for example, uses "first: beginning", not "first: best".
- **Greek:** every token has a context-specific gloss.

This is the verified data available for "contextual meaning".

## Check 4: Lexicons

- STEPBible's brief lexicons (TBESH for Hebrew, TBESG for Greek) contain all 14,085 Strong's numbers that CrossWire uses. None are missing.
- Each entry has: part of speech, short gloss, transliteration, and a definition. The Hebrew definitions are an abridged BDB; the Greek mostly Abbott-Smith.
- Part of speech is blank for 256 of the 18,085 entries.
- "Other KJV renderings of this word" and "number of occurrences" don't need a lexicon. They can be counted directly from CrossWire's links, which makes them exact for this KJV text.

## Check 5: Cross-references

- **Size:** 344,799 links, from 29,364 verses (94.4% of KJV verses).
- **Ranges:** 88,150 links point to a range of verses.
- **Votes:**
  - Links are ranked by community votes: the median is 3, and 1,192 have negative votes.
  - Recommendation: hide links with votes of 0 or less (3,377).
- **Verse format:** one link uses a verse that doesn't exist in KJV numbering (3 John 1:15) and will be dropped.
- **Provenance:** OpenBible says the data comes mainly from the Treasury of Scripture Knowledge, blended with other sources. The app should label it that way, not as pure TSK.

## Gaps: requirements with no verified source

| Requirement | Finding | Proposed handling |
|---|---|---|
| English synonyms | No openly licensed dataset gives synonyms for Bible words | Show "Other KJV renderings" (counted from the text) and the lexicon gloss. Don't label them synonyms. |
| Contextual explanation | Only sense-level data (above) | Show the sense chosen for the verse. No free-text explanation. |
| Theological interpretation | No source; the AI assistant is out of scope | Leave out |
| Grammar for ambiguous OT tokens | 6.2% of OT links | Show the word and definition; mark grammar "not verified for this occurrence" |
| Unlinked words | 17,816 OT, 308 NT | Make them tappable, with "No original-language link in the source data" |
| Searchable Bible dictionary | Not sourced yet | Check public-domain dictionaries (e.g. Easton's 1897) in stage 4 |
| Printed-edition check | No 1769 scan compared | Check the 4 verses in Check 1 against a scan before correcting them |

## Decisions needed

- **D1. æ ligature and en dashes.** Options:
  - (a) Keep CrossWire exactly as published.
  - (b) Restore æ in the 95 words where the thiagobodruk copy has it, and record each change in a correction list.

  **Recommendation: (b)**, because the spec forbids silent modernisation, and a published correction list keeps the change visible.
- **D2. The 3 likely CrossWire errors** (Genesis 25:4, Joshua 19:2, 1 Corinthians 4:15). **Recommendation:** correct them through the same published correction list once a printed 1769 scan confirms them. Until then, show CrossWire's text with a note.
- **D3. Licence position.** CrossWire's "any purpose" grant, STEPBible's CC BY, and OpenBible's CC BY all need attribution in the app. Confirm you accept the small risk in the CrossWire GPL wording.
- **D4. Open Scriptures Strong's dictionary.** It is CC BY-SA, so any file containing it must stay CC BY-SA. STEPBible covers every number, and KJV renderings can be counted from the text. **Recommendation:** drop it.

## Decision log

| # | Decision | Evidence | Inference | Confidence |
|---|---|---|---|---|
| 1 | Drop kaiserlik | 3,450 truncated verses; no licence | Text and licence both fail the spec | High |
| 2 | CrossWire as base text | Agrees with an independent copy in 31,098 of 31,102 verses | Fit as the KJV source, with a short correction list | High |
| 3 | CrossWire for English-to-Strong's links | Link coverage figures in Check 2; phrase-level links | Best available openly licensed KJV alignment; phrase-level, not word-level | Medium-high |
| 4 | STEPBible for Hebrew/Greek detail | All verses present; join figures in Check 3 | About 93% of OT links resolve to a token or a single lexeme; NT fully covered by CrossWire | Medium-high |
| 5 | OpenBible for cross-references | CC BY; 94.4% verse coverage | Usable with a vote threshold and honest labelling | Medium |
| 6 | No synonyms or theology fields | No licensed source found | Showing them would mean fabricated data | High |

## Reproducing this report

The scripts are in `tools/verification/`. They read the source copies from a local folder, so nothing in them downloads or runs source code:

```bash
python3 -I tools/verification/stage1_parse.py    SOURCES_DIR WORK_DIR
python3 -I tools/verification/stage1_compare.py  WORK_DIR
python3 -I tools/verification/stage1_coverage.py SOURCES_DIR WORK_DIR
python3 -I tools/verification/stage1_join2.py    SOURCES_DIR WORK_DIR
```

`SOURCES_DIR` must contain `crosswire-kjv/`, `stepbible/`, `kjv_en.json` (kaiserlik English text), and `dl/` with the Gutenberg, thiagobodruk and OpenBible files at the versions in the table above.
