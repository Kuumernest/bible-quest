"""Stage 1: normalise every KJV copy into one shape for comparison.

Usage: python3 -I stage1_parse.py EXT_DIR OUT_DIR
Writes OUT_DIR/<source>.json = {"Gen.1.1": {"text": ..., ...}, ...}
"""
import json, os, re, sys, html

EXT, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)

# Canonical 66-book order with each source's book code.
BOOKS = [
    # (osis, kaiserlik, step, display name)
    ("Gen","Gen","Gen","Genesis"),("Exod","Exo","Exo","Exodus"),("Lev","Lev","Lev","Leviticus"),
    ("Num","Num","Num","Numbers"),("Deut","Deu","Deu","Deuteronomy"),("Josh","Jos","Jos","Joshua"),
    ("Judg","Jdg","Jdg","Judges"),("Ruth","Rth","Rut","Ruth"),("1Sam","1Sa","1Sa","1 Samuel"),
    ("2Sam","2Sa","2Sa","2 Samuel"),("1Kgs","1Ki","1Ki","1 Kings"),("2Kgs","2Ki","2Ki","2 Kings"),
    ("1Chr","1Ch","1Ch","1 Chronicles"),("2Chr","2Ch","2Ch","2 Chronicles"),("Ezra","Ezr","Ezr","Ezra"),
    ("Neh","Neh","Neh","Nehemiah"),("Esth","Est","Est","Esther"),("Job","Job","Job","Job"),
    ("Ps","Psa","Psa","Psalms"),("Prov","Pro","Pro","Proverbs"),("Eccl","Ecc","Ecc","Ecclesiastes"),
    ("Song","Sng","Sng","Song of Solomon"),("Isa","Isa","Isa","Isaiah"),("Jer","Jer","Jer","Jeremiah"),
    ("Lam","Lam","Lam","Lamentations"),("Ezek","Eze","Ezk","Ezekiel"),("Dan","Dan","Dan","Daniel"),
    ("Hos","Hos","Hos","Hosea"),("Joel","Joe","Jol","Joel"),("Amos","Amo","Amo","Amos"),
    ("Obad","Oba","Oba","Obadiah"),("Jonah","Jon","Jon","Jonah"),("Mic","Mic","Mic","Micah"),
    ("Nah","Nah","Nam","Nahum"),("Hab","Hab","Hab","Habakkuk"),("Zeph","Zep","Zep","Zephaniah"),
    ("Hag","Hag","Hag","Haggai"),("Zech","Zec","Zec","Zechariah"),("Mal","Mal","Mal","Malachi"),
    ("Matt","Mat","Mat","Matthew"),("Mark","Mar","Mrk","Mark"),("Luke","Luk","Luk","Luke"),
    ("John","Jhn","Jhn","John"),("Acts","Act","Act","Acts"),("Rom","Rom","Rom","Romans"),
    ("1Cor","1Co","1Co","1 Corinthians"),("2Cor","2Co","2Co","2 Corinthians"),("Gal","Gal","Gal","Galatians"),
    ("Eph","Eph","Eph","Ephesians"),("Phil","Phl","Php","Philippians"),("Col","Col","Col","Colossians"),
    ("1Thess","1Th","1Th","1 Thessalonians"),("2Thess","2Th","2Th","2 Thessalonians"),
    ("1Tim","1Ti","1Ti","1 Timothy"),("2Tim","2Ti","2Ti","2 Timothy"),("Titus","Tit","Tit","Titus"),
    ("Phlm","Phm","Phm","Philemon"),("Heb","Heb","Heb","Hebrews"),("Jas","Jas","Jas","James"),
    ("1Pet","1Pe","1Pe","1 Peter"),("2Pet","2Pe","2Pe","2 Peter"),("1John","1Jo","1Jn","1 John"),
    ("2John","2Jo","2Jn","2 John"),("3John","3Jo","3Jn","3 John"),("Jude","Jde","Jud","Jude"),
    ("Rev","Rev","Rev","Revelation"),
]
json.dump(BOOKS, open(os.path.join(OUT, "books.json"), "w"))
OSIS = [b[0] for b in BOOKS]
K2O = {b[1]: b[0] for b in BOOKS}

TOKEN = re.compile(r"<[^>]+>|[^<]+")
ATTR = re.compile(r'(\w+(?:\.\w+)?)="([^"]*)"')


def osis_segment(seg):
    """Parse one verse (or title) of CrossWire OSIS into text plus word links."""
    text, words = [], []
    stack = []          # open element names
    skip = 0            # depth inside <note>
    cur_w = None
    for tok in TOKEN.findall(seg):
        if tok.startswith("<"):
            if tok.startswith("<!--"):
                continue
            close = tok.startswith("</")
            self_close = tok.endswith("/>")
            name = re.match(r"</?\s*([\w:]+)", tok).group(1)
            if name == "note":
                if close: skip -= 1
                elif not self_close: skip += 1
                continue
            if skip:
                continue
            if self_close:
                if name == "w":  # Greek word the KJV did not render
                    a = dict(ATTR.findall(tok))
                    words.append({"text": "", **parse_w(a)})
                continue
            if close:
                if stack and stack[-1][0] == name:
                    stack.pop()
                if name == "w" and cur_w is not None:
                    cur_w["text"] = re.sub(r"\s+", " ", cur_w["text"]).strip()
                    words.append(cur_w)
                    cur_w = None
                continue
            a = dict(ATTR.findall(tok))
            stack.append((name, a))
            if name == "w":
                cur_w = {"text": "", **parse_w(a)}
        else:
            if skip:
                continue
            s = html.unescape(tok)
            names = [n for n, _ in stack]
            if "divineName" in names:
                s = s.upper()
            italic = any(n == "transChange" and a.get("type") == "added" for n, a in stack)
            text.append((s, italic))
            if cur_w is not None:
                cur_w["text"] += s
                if italic:
                    cur_w["italic"] = True
    plain = re.sub(r"\s+", " ", "".join(s for s, _ in text)).strip()
    marked = re.sub(r"\s+", " ", "".join(f"[{s}]" if i and s.strip() else s for s, i in text)).strip()
    return plain, marked, words


def parse_w(a):
    lemmas = a.get("lemma", "").split()
    morph = a.get("morph", "").split()
    return {
        "strongs": [l.split(":", 1)[1] for l in lemmas if l.startswith("strong:")],
        "greek": [l.split(":", 1)[1] for l in lemmas if l.startswith("lemma.TR:")],
        "morph": [m.split(":", 1)[-1] for m in morph],
        "src": a.get("src", ""),
    }


def parse_crosswire():
    s = open(os.path.join(EXT, "crosswire-kjv", "kjv.osis.xml"), encoding="utf-8").read()
    out = {}
    for m in re.finditer(r'<verse osisID="([^"]+)" sID="[^"]+"/>(.*?)<verse eID="\1"/>', s, re.S):
        ref = m.group(1)
        plain, marked, words = osis_segment(m.group(2))
        out[ref] = {"text": plain, "marked": marked, "words": words}
    # Psalm titles sit between the chapter start and verse 1.
    titles = {}
    for m in re.finditer(r'<title type="psalm" canonical="true">(.*?)</title>\s*<verse osisID="(Ps\.\d+)\.1"', s, re.S):
        plain, marked, words = osis_segment(m.group(1))
        titles[m.group(2)] = {"text": plain, "marked": marked, "words": words}
    return out, titles


def parse_kaiserlik():
    d = json.load(open(os.path.join(EXT, "kjv_en.json")))
    out = {}
    for b, c, v, t in d["verses"]:
        t = t.replace("[fn]", "")
        title = ""
        mt = re.match(r"\[\[(.*?)\]\](\[[HG]\d+\])*\s*", t)
        if mt:
            title = mt.group(1)
            t = t[mt.end():]
        clean = lambda x: re.sub(r"\s+", " ", re.sub(r"\[[HG]\d+\]|</?em>", "", x)).strip()
        out[f"{K2O[b]}.{c}.{v}"] = {"text": clean(t), "title": clean(title)}
    return out


def parse_thiago():
    d = json.load(open(os.path.join(EXT, "dl", "thiago_kjv.json"), encoding="utf-8-sig"))
    out = {}
    for bi, book in enumerate(d):
        for ci, ch in enumerate(book["chapters"]):
            for vi, t in enumerate(ch):
                # This copy marks supplied words with {braces}.
                out[f"{OSIS[bi]}.{ci+1}.{vi+1}"] = {"text": re.sub(r"\s+", " ", t.replace("{", "").replace("}", "")).strip()}
    return out


def parse_gutenberg():
    s = open(os.path.join(EXT, "dl", "gutenberg-kjv.txt"), encoding="utf-8-sig").read().replace("\r\n", "\n")
    s = s.split("*** START OF THE PROJECT GUTENBERG EBOOK 10 ***", 1)[1]
    s = s.split("*** END OF THE PROJECT GUTENBERG EBOOK 10 ***", 1)[0]
    # Books start where a verse numbered 1:1 appears after a title line.
    starts = [m.start() for m in re.finditer(r"(?m)^1:1 ", s)]
    if len(starts) != 66:
        raise SystemExit(f"Gutenberg: expected 66 book starts, found {len(starts)}")
    out = {}
    for bi, st in enumerate(starts):
        end = starts[bi + 1] if bi + 1 < 66 else len(s)
        body = s[st:end]
        # Cut the next book's title, which precedes the next 1:1.
        last = list(re.finditer(r"(?:^|\s)\d+:\d+(?:\s|$)", body))[-1].start()
        cut = body.find("\n\n\n", last)
        if cut != -1:
            body = body[:cut]
        parts = re.split(r"(?:^|\s)(\d+):(\d+)(?:\s+|$)", " " + body)
        for i in range(1, len(parts) - 2, 3):
            c, v, t = parts[i], parts[i + 1], parts[i + 2]
            out[f"{OSIS[bi]}.{int(c)}.{int(v)}"] = {"text": re.sub(r"\s+", " ", t).strip()}
    return out


cw, titles = parse_crosswire()
json.dump(cw, open(os.path.join(OUT, "crosswire.json"), "w"), ensure_ascii=False)
json.dump(titles, open(os.path.join(OUT, "crosswire_titles.json"), "w"), ensure_ascii=False)
for name, fn in [("kaiserlik", parse_kaiserlik), ("thiago", parse_thiago), ("gutenberg", parse_gutenberg)]:
    d = fn()
    json.dump(d, open(os.path.join(OUT, f"{name}.json"), "w"), ensure_ascii=False)
    print(name, len(d))
print("crosswire", len(cw), "psalm titles", len(titles))
