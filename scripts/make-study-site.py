#!/usr/bin/env python3
"""Makes the study-site copy of this project: the Bible reader alone, without
the Bible Quest game or its server, for the separate bible-study deployment.

    python3 scripts/make-study-site.py <output folder>

The copy keeps the reader, commentaries, read-aloud, tools and data. It drops
functions/ and server/ (so Cloudflare runs no server code), marks index.html as
reader-only, names the app "KJV Word Explorer", and points the upload script at
the bible-study repository.
"""
import os, re, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'dist', 'bible-study'))
skip_top = {'functions', 'server', 'dist', '.wrangler', '.cache', 'node_modules', '.git'}
skip_files = {'desktop.png', 'mobile-reader.png', 'mobile-study.png'}

if os.path.exists(out):
    shutil.rmtree(out)
for dirpath, dirnames, filenames in os.walk(ROOT):
    rel = os.path.relpath(dirpath, ROOT)
    top = rel.split(os.sep)[0]
    if top in skip_top:
        dirnames[:] = []
        continue
    dirnames[:] = [d for d in dirnames if not (rel == '.' and d in skip_top)]
    os.makedirs(os.path.join(out, rel), exist_ok=True)
    for f in filenames:
        if rel == '.' and f in skip_files:
            continue
        shutil.copy2(os.path.join(dirpath, f), os.path.join(out, rel, f))

def edit(path, fn):
    p = os.path.join(out, path)
    s = open(p, encoding='utf-8', newline='').read()
    open(p, 'w', encoding='utf-8', newline='').write(fn(s))

edit('public/index.html', lambda s: s.replace('<html lang="en">', '<html lang="en" data-mode="reader">', 1)
     .replace('<title>Bible Quest</title>', '<title>KJV Word Explorer</title>')
     .replace('<span class="brand-text">Bible Quest</span>', '<span class="brand-text">KJV Word Explorer</span>')
     .replace('<a href="#/" class="brand">', '<a href="#/bible" class="brand">'))
edit('public/manifest.webmanifest', lambda s: s.replace('"name": "Bible Quest"', '"name": "KJV Word Explorer"')
     .replace('"short_name": "Bible Quest"', '"short_name": "KJV Explorer"')
     .replace('Learn the King James Bible through an adventure of puzzles, quizzes and the Hebrew and Greek words behind the English.',
              'Read the King James Bible with the Hebrew and Greek behind each word, commentaries, and read-aloud.'))
edit('upload-to-github.bat', lambda s: s.replace('Kuumernest/bible-quest.git', 'Kuumernest/bible-study.git')
     .replace('echo For Bible Quest, the D1 database and ADMIN_EMAILS must be set once: see README, "Set up the game server".\r\n', ''))
print(f'Study site written to {out}')
