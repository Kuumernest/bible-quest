#!/usr/bin/env python3
"""Builds the commentary data from public-domain CrossWire SWORD modules.

    pip install pysword
    python3 scripts/build-commentary.py

Downloads each module (pinned by name; versions recorded in the output), reads
every verse entry, turns the OSIS/ThML markup into plain text with a few safe
markers, and writes public/data/commentary/<source>/<Book>.json plus an index.

Markers in the text (the browser turns these into elements, never into HTML):
  ⟦osisRef|label⟧   a link to another passage
  ‹i› ... ‹/i›   italics        ‹b› ... ‹/b›   bold
Paragraphs are separated by a blank line.
"""
import html, io, json, os, re, sys, urllib.request, zipfile
from pysword.bible import SwordBible, BlockType

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, '.cache', 'sword')
OUT = os.path.join(ROOT, 'public', 'data', 'commentary')
MIRROR = 'https://www.crosswire.org/ftpmirror/pub/sword'

# id, CrossWire module, tradition shown to readers, author line, years, short note
SOURCES = [
    ('catena', 'Catena', 'Church Fathers (compiled by a Catholic theologian)', 'Thomas Aquinas, Catena Aurea', 'c. 1263, English 1841',
     'A chain of comments from the early Church Fathers on the four Gospels, compiled by Thomas Aquinas.'),
    ('luther', 'Luther', 'Lutheran', 'Martin Luther', '1520s to 1540s',
     'Luther on selected passages, from his sermons, lectures and commentaries.'),
    ('calvin', 'CalvinCommentaries', 'Reformed', 'John Calvin, Commentaries', '1540 to 1564',
     'Calvin\'s verse-by-verse commentaries on most books of the Bible.'),
    ('geneva', 'Geneva', 'Reformed (Reformation era)', 'Geneva Bible notes', '1560 to 1599',
     'The marginal notes of the Geneva Bible, the English Bible of the Reformers and the Puritans.'),
    ('mhcc', 'MHCC', 'Puritan / Presbyterian', 'Matthew Henry, Concise Commentary', '1706 to 1721',
     'The concise edition of Matthew Henry\'s devotional commentary on the whole Bible.'),
    ('wesley', 'Wesley', 'Methodist', 'John Wesley, Explanatory Notes', '1755 to 1766',
     'Short notes on the whole Bible by the founder of Methodism.'),
    ('clarke', 'Clarke', 'Wesleyan-Arminian (Methodist scholar)', 'Adam Clarke, Commentary', '1810 to 1826',
     'A scholarly commentary with notes on the Hebrew and Greek, by a Methodist theologian.'),
    ('jfb', 'JFB', 'Evangelical (Scottish Presbyterian and Anglican)', 'Jamieson, Fausset and Brown', '1871',
     'A critical and explanatory commentary on the whole Bible.'),
    ('tdavid', 'TDavid', 'Baptist', 'Charles H. Spurgeon, The Treasury of David', '1865 to 1885',
     'Spurgeon\'s exposition of the Psalms.'),
    ('scofield', 'Scofield', 'Dispensational', 'Scofield Reference Notes', '1917',
     'The notes of the 1917 Scofield Reference Bible.'),
]

BOOKS = json.load(open(os.path.join(ROOT, 'public', 'data', 'manifest.json')))['books']


def conf(module):
    lower = module.lower()
    path = os.path.join(CACHE, 'mods.d', f'{lower}.conf')
    if not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        data = urllib.request.urlopen(f'{MIRROR}/raw/mods.d.tar.gz', timeout=120).read()
        import tarfile
        tarfile.open(fileobj=io.BytesIO(data)).extractall(CACHE)
    out = {}
    for line in open(path, encoding='utf-8', errors='replace'):
        if '=' in line and not line.startswith('#'):
            k, v = line.split('=', 1)
            out.setdefault(k.strip(), v.strip())
    return out


def fetch(module):
    c = conf(module)
    target = os.path.join(CACHE, c['DataPath'].lstrip('./'))
    if not os.path.isdir(target) or not os.listdir(target):
        data = urllib.request.urlopen(f'{MIRROR}/packages/rawzip/{module}.zip', timeout=600).read()
        zipfile.ZipFile(io.BytesIO(data)).extractall(CACHE)
    return c, target


TAG = re.compile(r'<[^>]+>')


def clean(raw):
    t = raw
    t = re.sub(r'<(title|note)[^>]*type="(?:x-strongsMarkup|crossReference)"[^>]*>.*?</\1>', ' ', t, flags=re.S)
    t = re.sub(r'<reference[^>]*osisRef="([^"]+)"[^>]*>(.*?)</reference>',
               lambda m: f'⟦{m.group(1).replace("Bible:", "").split()[0]}|{TAG.sub("", m.group(2))}⟧', t, flags=re.S)
    t = re.sub(r'<hi type="(?:italic|emphasis)">(.*?)</hi>', '‹i›\\1‹/i›', t, flags=re.S)
    t = re.sub(r'<hi type="bold">(.*?)</hi>', '‹b›\\1‹/b›', t, flags=re.S)
    t = re.sub(r'<(?:i|em)>(.*?)</(?:i|em)>', '‹i›\\1‹/i›', t, flags=re.S | re.I)
    t = re.sub(r'<(?:b|strong)>(.*?)</(?:b|strong)>', '‹b›\\1‹/b›', t, flags=re.S | re.I)
    t = re.sub(r'<(?:lb|br|p|div[^>]*type="(?:x-p|paragraph)"|/p)[^>]*>', '\n\n', t, flags=re.I)
    t = TAG.sub(' ', t)
    t = html.unescape(t)
    t = re.sub(r'[ \t\r\f\v]+', ' ', t)
    t = re.sub(r' *\n *', '\n', t)
    t = re.sub(r'\n{3,}', '\n\n', t).strip()
    # Markers left open or empty by odd markup.
    t = re.sub('‹([ib])›\\s*‹/\\1›', '', t)
    for m in 'ib':
        opens = t.count(f'‹{m}›'); closes = t.count(f'‹/{m}›')
        if opens != closes:
            t = t.replace(f'‹{m}›', '').replace(f'‹/{m}›', '')
    return t


def build(src):
    sid, module, tradition, author, years, about = src
    c, path = fetch(module)
    drv = c.get('ModDrv', 'zCom').lower()
    mtype = 'ztext4' if drv.endswith('4') else 'ztext'
    block = {'BOOK': BlockType.BOOK, 'CHAPTER': BlockType.CHAPTER, 'VERSE': BlockType.VERSE}[c.get('BlockType', 'CHAPTER').upper()]
    bible = SwordBible(path + '/', mtype, c.get('Versification', 'KJV').lower(), c.get('Encoding', 'UTF-8').lower().replace('-', ''),
                       c.get('SourceType', 'OSIS'), block)
    os.makedirs(os.path.join(OUT, sid), exist_ok=True)
    covered = []
    entries = 0
    for b in BOOKS:
        chapters = {}
        for ci, nverses in enumerate(b['verses']):
            ch = ci + 1
            notes = []
            last_text = None
            for v in range(1, nverses + 1):
                try:
                    raw = bible.get(books=[b['name'] if b['name'] != 'Song of Solomon' else 'Song of Solomon'], chapters=[ch], verses=[v], clean=False)
                except Exception:
                    raw = ''
                text = clean(raw) if raw and raw.strip() else ''
                if not text:
                    continue
                if text == last_text and notes and notes[-1][1] == v - 1:
                    notes[-1][1] = v          # a linked verse: same note covers a range
                    continue
                notes.append([v, v, text])
                last_text = text
            # A note on the first verse of a group often covers the verses after it
            # that have no note of their own. Record that span so the reader can find it.
            for i, n in enumerate(notes):
                nxt = notes[i + 1][0] if i + 1 < len(notes) else nverses + 1
                n.append(nxt - 1)          # [start, end, text, reachesTo]
            if notes:
                chapters[str(ch)] = notes
                entries += len(notes)
        if chapters:
            covered.append(b['id'])
            with open(os.path.join(OUT, sid, f"{b['id']}.json"), 'w', encoding='utf-8') as f:
                json.dump(chapters, f, ensure_ascii=False, separators=(',', ':'))
    return {
        'id': sid, 'module': module, 'version': c.get('Version', ''), 'tradition': tradition, 'author': author, 'years': years,
        'about': about, 'license': c.get('DistributionLicense', 'Public Domain') or 'Public Domain', 'books': covered, 'entries': entries,
    }


def resolve_books():
    # pysword names books by their English names; map ours where they differ.
    from pysword.canons import canons
    names = [bk[0] for bk in canons['kjv']['ot'] + canons['kjv']['nt']]
    for b, n in zip(BOOKS, names):
        b['name'] = n


if __name__ == '__main__':
    resolve_books()
    only = set(sys.argv[1:])
    index = []
    for s in SOURCES:
        if only and s[0] not in only:
            continue
        info = build(s)
        index.append(info)
        print(f"{info['id']:9s} {info['entries']:6d} notes, {len(info['books']):2d} books  ({info['author']})", flush=True)
    if not only:
        with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8') as f:
            json.dump({'about': 'Public-domain commentaries from the CrossWire Bible Society SWORD library, converted by scripts/build-commentary.py.',
                       'sources': index}, f, ensure_ascii=False, indent=1)
