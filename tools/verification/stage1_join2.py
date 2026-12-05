"""Stage 1: test better join keys.
NT: CrossWire's Greek form (lemma.TR) against TAGNT's Greek form, accents removed.
OT: when a Strong's number occurs more than once in a verse, pick the TAHOT token
    whose English gloss shares a word with the KJV phrase.

Usage: python3 -I stage1_join2.py EXT_DIR STAGE1_DIR
"""
import json, re, sys, glob, os, collections, unicodedata

EXT, D = sys.argv[1], sys.argv[2]
BOOKS = json.load(open(f"{D}/books.json"))
O2S = {b[0]: b[2] for b in BOOKS}
OT = {b[0] for b in BOOKS[:39]}
cw = json.load(open(f"{D}/crosswire.json"))
titles = json.load(open(f"{D}/crosswire_titles.json"))
REF = re.compile(r"^([1-3A-Za-z][a-z0-9A-Z]{2})\.(\d+)\.(\d+)(?:\([\d.]+\))?#(\d+)=(\S*)")
num = lambda s: int(re.sub(r"\D", "", s) or 0)


def bare(g):
    g = unicodedata.normalize("NFD", g.lower())
    g = "".join(ch for ch in g if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^α-ως]", "", g).replace("ς", "σ")


tagnt = collections.defaultdict(list)
for f in sorted(glob.glob(os.path.join(EXT, "stepbible", "Translators Amalgamated OT+NT", "TAGNT*.txt"))):
    for line in open(f, encoding="utf-8"):
        m = REF.match(line)
        if not m:
            continue
        cols = line.rstrip("\n").split("\t")
        if "TR" not in cols[5].split("+"):
            continue
        b, c, v, _, _ = m.groups()
        form = bare(cols[1].split("(")[0])
        tagnt[f"{b}.{c}.{v}"].append({"form": form, "n": num(cols[3].split("=")[0])})

nt = collections.Counter()
for ref, v in cw.items():
    b, c, vv = ref.split(".")
    if b in OT:
        continue
    toks = tagnt.get(f"{O2S[b]}.{c}.{vv}", [])
    forms = collections.Counter(t["form"] for t in toks)
    fn = collections.Counter((t["form"], t["n"]) for t in toks)
    for w in v["words"]:
        for i, g in enumerate(w["greek"]):
            nt["Greek words linked by CrossWire"] += 1
            f = bare(g)
            n = num(w["strongs"][i]) if i < len(w["strongs"]) else 0
            if fn[(f, n)] == 1:
                nt["unique by form + number"] += 1
            elif forms[f] == 1:
                nt["unique by form only (number differs)"] += 1
            elif forms[f] > 1:
                nt["form repeats in verse (needs word order)"] += 1
            else:
                nt["form not found"] += 1

# OT: resolve repeats with the English gloss
tahot = collections.defaultdict(list)
for f in sorted(glob.glob(os.path.join(EXT, "stepbible", "Translators Amalgamated OT+NT", "TAHOT*.txt"))):
    for line in open(f, encoding="utf-8"):
        m = REF.match(line)
        if not m:
            continue
        cols = line.rstrip("\n").split("\t")
        b, c, v, _, _ = m.groups()
        core = re.findall(r"\{(H\d+)[A-Za-z]?\}", cols[4])
        gloss = set(re.findall(r"[a-z]+", cols[3].lower())) - {"the", "a", "of", "and", "to", "in", "obj"}
        tahot[f"{b}.{c}.{v}"].append({"n": [num(x) for x in core], "gloss": gloss})

ot = collections.Counter()
for ref, v in cw.items():
    b, c, vv = ref.split(".")
    if b not in OT:
        continue
    toks = tahot.get(f"{O2S[b]}.{c}.{vv}", [])
    words = list(v["words"]) + (titles[f"{b}.{c}"]["words"] if vv == "1" and f"{b}.{c}" in titles else [])
    for w in words:
        eng = set(re.findall(r"[a-z]+", w["text"].lower()))
        for s in w["strongs"]:
            n = num(s)
            if not n:
                continue
            cands = [t for t in toks if n in t["n"]]
            if len(cands) <= 1:
                continue
            ot["repeated-number links"] += 1
            hits = [t for t in cands if t["gloss"] & eng]
            glosses = {frozenset(t["gloss"]) for t in cands}
            if len(glosses) == 1:
                ot["all candidates are the same word (any choice is the same lexeme)"] += 1
            elif len(hits) == 1:
                ot["resolved by English gloss"] += 1
            else:
                ot["still ambiguous"] += 1

print("NT", dict(nt))
print("OT", dict(ot))
json.dump({"nt_by_greek_form": dict(nt), "ot_repeats": dict(ot)}, open(f"{D}/join2.json", "w"), indent=1)
