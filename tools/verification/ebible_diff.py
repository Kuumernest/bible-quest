"""Compare CrossWire with eBible's eng-kjv (same lineage, maintained later)."""
import json, re, sys, glob, os
EXT, D = sys.argv[1], sys.argv[2]
B = json.load(open(f"{D}/books.json"))
U2O = {}
for f in glob.glob(f"{EXT}/dl/eng-kjv/*.usfm"):
    m = re.match(r"\d+-(\w{3})eng", os.path.basename(f))
    if m: U2O[m.group(1)] = f
usfm_codes = ["GEN","EXO","LEV","NUM","DEU","JOS","JDG","RUT","1SA","2SA","1KI","2KI","1CH","2CH","EZR","NEH","EST","JOB","PSA","PRO","ECC","SNG","ISA","JER","LAM","EZK","DAN","HOS","JOL","AMO","OBA","JON","MIC","NAM","HAB","ZEP","HAG","ZEC","MAL","MAT","MRK","LUK","JHN","ACT","ROM","1CO","2CO","GAL","EPH","PHP","COL","1TH","2TH","1TI","2TI","TIT","PHM","HEB","JAS","1PE","2PE","1JN","2JN","3JN","JUD","REV"]
eb = {}
for code, b in zip(usfm_codes, B):
    s = open(U2O[code], encoding="utf-8").read()
    s = re.sub(r"\\f .*?\\f\*", "", s, flags=re.S)
    s = re.sub(r"\\x .*?\\x\*", "", s, flags=re.S)
    s = re.sub(r"\\d .*?(?=\\v |\\c |\Z)", "", s, flags=re.S)  # psalm titles
    ch = 0
    for line in re.split(r"(?=\\c \d+|\\v \d+)", s):
        m = re.match(r"\\c (\d+)", line)
        if m: ch = int(m.group(1)); continue
        m = re.match(r"\\v (\d+)\s(.*)", line, re.S)
        if m:
            t = re.sub(r"\|[^\\]*?\\\+?w\*", "", m.group(2))
            t = re.sub(r"\\\+?[a-z0-9]+\*?", "", t)
            eb[f"{b[0]}.{ch}.{int(m.group(1))}"] = re.sub(r"\s+", " ", t).strip()
json.dump(eb, open(f"{D}/ebible.json", "w"), ensure_ascii=False)
cw = json.load(open(f"{D}/crosswire.json")); g = json.load(open(f"{D}/gutenberg.json")); th = json.load(open(f"{D}/thiago.json"))
def W(t, loose=True):
    t = t.lower().replace("’", "'")
    if loose: t = t.replace("æ", "e").replace("ae", "e").replace("-", "").replace("–", "")
    return re.findall(r"[a-zæ]+(?:'[a-z]+)*", t)
print("ebible verses", len(eb), "missing", [r for r in cw if r not in eb][:5])
diffs = []
for r in cw:
    if r in eb and W(cw[r]["text"]) != W(eb[r]):
        diffs.append({"ref": r, "crosswire": cw[r]["text"], "ebible": eb[r],
                      "ebible_matches_gutenberg": W(eb[r]) == W(g[r]["text"]), "ebible_matches_thiago": W(eb[r]) == W(th[r]["text"])})
json.dump(diffs, open(f"{D}/ebible_diffs.json", "w"), ensure_ascii=False, indent=1)
print("word-level differences", len(diffs))
for d in diffs[:40]: print(d["ref"], d["ebible_matches_gutenberg"], d["ebible_matches_thiago"], "|", d["crosswire"][:90], "||", d["ebible"][:90])
lig = sum(len(re.findall("æ|Æ", t)) for t in eb.values()); print("ebible æ count", lig)
