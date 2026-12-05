"""Stage 1: compare the CrossWire KJV text against three other copies.

Usage: python3 -I stage1_compare.py STAGE1_DIR
Writes STAGE1_DIR/compare.json and prints a summary.
"""
import json, re, sys, difflib, collections

D = sys.argv[1]
SRC = ["crosswire", "gutenberg", "thiago", "kaiserlik"]
data = {s: json.load(open(f"{D}/{s}.json")) for s in SRC}
refs = list(data["crosswire"].keys())


def norm_chars(t):
    t = t.replace("’", "'").replace("‘", "'").replace("¶", "")
    t = re.sub(r"\s+([,;:.!?)])", r"\1", t)       # "LORD ," -> "LORD,"
    return re.sub(r"\s+", " ", t).strip()


def words(t, loose=True):
    t = norm_chars(t).lower()
    if loose:
        # Ignore spelling conventions: hyphenated names and the ae ligature.
        t = t.replace("æ", "e").replace("ae", "e").replace("-", "").replace("–", "")
    else:
        t = t.replace("-", " ").replace("–", " ")
    return re.findall(r"[a-zæ]+(?:'[a-zæ]+)*", t)


def classify(a, b):
    """a = CrossWire, b = other copy."""
    if norm_chars(a) == norm_chars(b):
        return "same"
    wa, wb = words(a), words(b)
    if wa == wb and words(a, False) != words(b, False):
        return "spelling convention (hyphen or ae)"
    if wa == wb:
        if norm_chars(a).lower() == norm_chars(b).lower():
            return "case only"
        return "punctuation"
    if len(wb) < len(wa) and wa[:len(wb)] == wb:
        return "other copy cut short"
    if len(wa) < len(wb) and wb[:len(wa)] == wa:
        return "CrossWire cut short"
    return "words differ"


def diff_words(a, b):
    wa, wb = words(a), words(b)
    out = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, wa, wb, autojunk=False).get_opcodes():
        if op != "equal":
            out.append(f"{' '.join(wa[i1:i2]) or '∅'} → {' '.join(wb[j1:j2]) or '∅'}")
    return "; ".join(out)


result = {"pairs": {}, "verdicts": {}}
for other in SRC[1:]:
    counts = collections.Counter()
    samples = collections.defaultdict(list)
    for r in refs:
        a, b = data["crosswire"][r]["text"], data[other][r]["text"]
        k = classify(a, b)
        counts[k] += 1
        if k != "same":
            samples[k].append({"ref": r, "crosswire": a, other: b, "diff": diff_words(a, b)})
    result["pairs"][other] = {"counts": dict(counts), "samples": samples}

# Word-level vote per verse: does CrossWire agree with the other copies?
verdict = collections.Counter()
alone = []
for r in refs:
    w = {s: words(data[s][r]["text"]) for s in SRC}
    agree = [s for s in SRC[1:] if w[s] == w["crosswire"]]
    indep = [s for s in ("gutenberg", "thiago") if w[s] == w["crosswire"]]
    if len(agree) == 3:
        verdict["all four agree"] += 1
    elif indep:
        verdict["CrossWire agrees with at least one of Gutenberg/thiago"] += 1
    else:
        verdict["CrossWire agrees with neither Gutenberg nor thiago"] += 1
        alone.append({"ref": r, "crosswire": data["crosswire"][r]["text"],
                      "gutenberg": data["gutenberg"][r]["text"], "thiago": data["thiago"][r]["text"],
                      "vs_gutenberg": diff_words(data["crosswire"][r]["text"], data["gutenberg"][r]["text"]),
                      "vs_thiago": diff_words(data["crosswire"][r]["text"], data["thiago"][r]["text"]),
                      "gutenberg_equals_thiago": w["gutenberg"] == w["thiago"]})
result["verdicts"] = {"counts": dict(verdict), "crosswire_alone": alone}

# Which word substitutions recur (spelling-edition differences rather than errors)?
subs = collections.Counter()
for other in ("gutenberg", "thiago"):
    for s in result["pairs"][other]["samples"].get("words differ", []):
        for d in s["diff"].split("; "):
            subs[(other, d)] += 1
result["recurring_substitutions"] = [[o, d, n] for (o, d), n in subs.most_common(60)]

json.dump(result, open(f"{D}/compare.json", "w"), ensure_ascii=False, indent=1)
for other, p in result["pairs"].items():
    print(other, p["counts"])
print(result["verdicts"]["counts"])
print("crosswire alone:", len(alone), "of which gutenberg==thiago:", sum(a["gutenberg_equals_thiago"] for a in alone))
for o, d, n in result["recurring_substitutions"][:40]:
    print(f"  {o:9} {n:5}  {d}")
