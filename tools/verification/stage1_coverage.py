"""Stage 1: measure tagging coverage and test joining CrossWire KJV tags to STEPBible.

Usage: python3 -I stage1_coverage.py EXT_DIR STAGE1_DIR
Writes STAGE1_DIR/coverage.json and prints a summary.
"""
import json, re, sys, glob, os, collections

EXT, D = sys.argv[1], sys.argv[2]
BOOKS = json.load(open(f"{D}/books.json"))
O2S = {b[0]: b[2] for b in BOOKS}
OT = {b[0] for b in BOOKS[:39]}
cw = json.load(open(f"{D}/crosswire.json"))
titles = json.load(open(f"{D}/crosswire_titles.json"))
WORD = re.compile(r"[A-Za-zæÆ]+(?:['’][A-Za-z]+)*")
num = lambda s: int(re.sub(r"\D", "", s) or 0)
R = {}

# ---------- 1. CrossWire: how much English is linked ----------
cov = {t: collections.Counter() for t in ("OT", "NT")}
untagged_samples = collections.Counter()
fully = {"OT": 0, "NT": 0}
verses_n = {"OT": 0, "NT": 0}
for ref, v in list(cw.items()) + [(k + ".title", t) for k, t in titles.items()]:
    t = "OT" if ref.split(".")[0] in OT else "NT"
    c = cov[t]
    total = len(WORD.findall(v["text"]))
    tagged = sum(len(WORD.findall(w["text"])) for w in v["words"] if w["strongs"] and w["text"])
    # Supplied (italic) words have no original-language word by design.
    supplied = len(WORD.findall(" ".join(re.findall(r"\[([^\]]*)\]", v["marked"]))))
    supplied_in_w = sum(len(WORD.findall(w["text"])) for w in v["words"] if w["strongs"] and w.get("italic"))
    c["english words"] += total
    c["words inside a Strong's link"] += tagged
    c["supplied (italic) words"] += supplied
    c["untagged, not supplied"] += max(0, total - tagged - (supplied - supplied_in_w))
    c["links"] += sum(1 for w in v["words"] if w["strongs"])
    c["links with grammar code"] += sum(1 for w in v["words"] if w["strongs"] and w["morph"])
    c["Greek words not rendered in English"] += sum(1 for w in v["words"] if not w["text"])
    if not ref.endswith(".title"):
        verses_n[t] += 1
        if total - tagged - (supplied - supplied_in_w) <= 0:
            fully[t] += 1
    # Collect what the untagged words are, to judge whether gaps matter.
    plain = v["marked"]
    for w in v["words"]:
        if w["strongs"] and w["text"]:
            plain = plain.replace(w["text"], " ", 1)
    plain = re.sub(r"\[[^\]]*\]", " ", plain)
    for x in WORD.findall(plain):
        untagged_samples[(t, x.lower())] += 1
for t in cov:
    cov[t]["verses"] = verses_n[t]
    cov[t]["verses where every non-supplied word is linked"] = fully[t]
R["crosswire_coverage"] = {t: dict(c) for t, c in cov.items()}
R["crosswire_untagged_top"] = {t: [[w, n] for (tt, w), n in untagged_samples.most_common(400) if tt == t][:40] for t in cov}

# Grammar code systems actually present
morph_kinds = collections.Counter()
for v in cw.values():
    for w in v["words"]:
        for m in w["morph"]:
            morph_kinds["Strong's TVM verb code (OT)" if re.match(r"TH?\d", m) else "Robinson (NT)"] += 1
R["crosswire_morph_kinds"] = dict(morph_kinds)

# ---------- 2. STEPBible TAHOT / TAGNT ----------
REF = re.compile(r"^([1-3A-Za-z][a-z0-9A-Z]{2})\.(\d+)\.(\d+)(?:\([\d.]+\))?#(\d+)=(\S*)")
tahot = collections.defaultdict(list)
aram_verses = set()
tahot_types = collections.Counter()
for f in sorted(glob.glob(os.path.join(EXT, "stepbible", "Translators Amalgamated OT+NT", "TAHOT*.txt"))):
    for line in open(f, encoding="utf-8"):
        m = REF.match(line)
        if not m:
            continue
        cols = line.rstrip("\n").split("\t")
        b, c, v, _, typ = m.groups()
        tahot_types[typ] += 1
        grammar = cols[5]
        core = re.findall(r"\{(H\d+)[A-Za-z]?\}", cols[4]) or [x for x in re.findall(r"H\d+", cols[4]) if num(x) < 9000]
        lang = grammar[:1]
        key = f"{b}.{c}.{v}"
        if lang == "A":
            aram_verses.add(key)
        tahot[key].append({"n": [num(x) for x in core], "grammar": grammar, "lang": lang, "type": typ})

tagnt = collections.defaultdict(list)
for f in sorted(glob.glob(os.path.join(EXT, "stepbible", "Translators Amalgamated OT+NT", "TAGNT*.txt"))):
    for line in open(f, encoding="utf-8"):
        m = REF.match(line)
        if not m:
            continue
        cols = line.rstrip("\n").split("\t")
        b, c, v, _, typ = m.groups()
        st, _, gram = cols[3].partition("=")
        editions = cols[5].split("+")
        tagnt[f"{b}.{c}.{v}"].append({"n": num(st), "grammar": gram, "tr": "TR" in editions})

R["stepbible"] = {
    "TAHOT verses": len(tahot), "TAHOT word rows": sum(map(len, tahot.values())),
    "TAHOT Aramaic word rows": sum(1 for vs in tahot.values() for w in vs if w["lang"] == "A"),
    "TAHOT verses with Aramaic": len(aram_verses),
    "TAGNT verses": len(tagnt), "TAGNT word rows": sum(map(len, tagnt.values())),
    "TAGNT rows in the TR edition": sum(1 for vs in tagnt.values() for w in vs if w["tr"]),
}
# Aramaic ranges as chapter list
ach = collections.Counter(".".join(k.split(".")[:2]) for k in aram_verses)
R["aramaic_chapters"] = dict(sorted(ach.items(), key=lambda x: (x[0].split(".")[0], int(x[0].split(".")[1]))))

# ---------- 3. Join CrossWire links to STEPBible tokens ----------
join = {t: collections.Counter() for t in ("OT", "NT")}
morph_agree = collections.Counter()
missing_verse = collections.Counter()
for ref, v in cw.items():
    b, c, vv = ref.split(".")
    t = "OT" if b in OT else "NT"
    key = f"{O2S[b]}.{c}.{vv}"
    words = list(v["words"])
    if t == "OT" and int(vv) == 1 and f"{b}.{c}" in titles:
        words += titles[f"{b}.{c}"]["words"]
    if t == "OT":
        toks = tahot.get(key)
        pool = collections.Counter(n for tk in toks for n in tk["n"]) if toks else None
    else:
        toks = [x for x in tagnt.get(key, []) if x["tr"]]
        pool = collections.Counter(x["n"] for x in toks) if toks else None
    if not pool:
        missing_verse[t] += 1
        continue
    for w in words:
        for s in w["strongs"]:
            n = num(s)
            if n == 0 or (t == "OT" and n >= 8674 and s.startswith("TH")):
                continue
            join[t]["CrossWire Strong's numbers"] += 1
            if pool[n] == 0:
                join[t]["no token with that number in the verse"] += 1
            elif pool[n] == 1:
                join[t]["exactly one matching token"] += 1
                if t == "NT" and w["morph"] and len(w["strongs"]) == len(w["morph"]):
                    cwm = w["morph"][w["strongs"].index(s)]
                    tg = next(x["grammar"] for x in toks if x["n"] == n)
                    morph_agree["same grammar code" if cwm == tg.split("-T")[0] or cwm == tg else "different grammar code"] += 1
            else:
                join[t]["several tokens with that number (needs word order)"] += 1
for t in join:
    join[t]["verses missing on STEPBible side"] = missing_verse[t]
R["join"] = {t: dict(c) for t, c in join.items()}
R["nt_grammar_agreement_on_unique_matches"] = dict(morph_agree)

# ---------- 4. Lexicons ----------
lex = {}
for f in glob.glob(os.path.join(EXT, "stepbible", "Lexicons", "TBES*.txt")):
    for line in open(f, encoding="utf-8"):
        cols = line.split("\t")
        if re.match(r"^[HG]\d{4}[A-Za-z]?$", cols[0]) and len(cols) > 7:
            lex.setdefault((cols[0][0], num(cols[0])), cols[5])
used = collections.Counter()
for v in list(cw.values()) + list(titles.values()):
    for w in v["words"]:
        for s in w["strongs"]:
            if num(s):
                used[(s[0], num(s))] += 1
missing = sorted(k for k in used if k not in lex)
pos = collections.Counter(p.split("-")[0] for p in lex.values())
R["lexicon"] = {
    "distinct Strong's numbers used by CrossWire": len(used),
    "found in STEPBible brief lexicons": len(used) - len(missing),
    "missing": [f"{a}{n}" for a, n in missing][:60],
    "missing link count": sum(used[k] for k in missing),
    "part-of-speech prefixes": dict(pos.most_common(15)),
}

# ---------- 5. Cross-references ----------
xr = os.path.join(EXT, "dl", "openbible-xref", "cross_references.txt")
rows = [l.rstrip("\n").split("\t") for l in open(xr, encoding="utf-8")][1:]
votes = [int(r[2]) for r in rows]
osis_ok = set(cw.keys())
bad = [r for r in rows if r[0] not in osis_ok or r[1].split("-")[0] not in osis_ok]
R["cross_references"] = {
    "rows": len(rows),
    "distinct source verses": len({r[0] for r in rows}),
    "share of KJV verses with at least one": round(len({r[0] for r in rows} & osis_ok) / len(osis_ok), 4),
    "rows pointing to a range": sum("-" in r[1] for r in rows),
    "rows with negative votes": sum(v < 0 for v in votes),
    "rows with votes <= 0": sum(v <= 0 for v in votes),
    "rows with refs not in KJV verse list": len(bad), "bad samples": bad[:5],
    "vote quartiles": sorted(votes)[len(votes)//4::len(votes)//4][:3],
}

json.dump(R, open(f"{D}/coverage.json", "w"), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in R.items() if k not in ("crosswire_untagged_top", "aramaic_chapters")}, ensure_ascii=False, indent=1))
print("aramaic chapters:", R["aramaic_chapters"])
print("untagged OT top:", R["crosswire_untagged_top"]["OT"][:25])
print("untagged NT top:", R["crosswire_untagged_top"]["NT"][:25])
