#!/usr/bin/env python3
"""Makes the Android launcher icons and splash screens, and the Windows icon,
from public/icon-512.png and public/icon-512-maskable.png.

    pip install pillow
    python3 scripts/app-icons.py
"""
import os
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PUB = os.path.join(ROOT, 'public')
RES = os.path.join(ROOT, 'app', 'android', 'app', 'src', 'main', 'res')
BG = (19, 33, 63, 255)  # #13213f, the manifest's background colour

icon = Image.open(os.path.join(PUB, 'icon-512.png')).convert('RGBA')
full = Image.open(os.path.join(PUB, 'icon-512-maskable.png')).convert('RGBA')

# Android launcher icons (legacy square and round) and adaptive foregrounds.
DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for d, k in DENS.items():
    folder = os.path.join(RES, f'mipmap-{d}')
    os.makedirs(folder, exist_ok=True)
    s = round(48 * k)
    icon.resize((s, s), Image.LANCZOS).save(os.path.join(folder, 'ic_launcher.png'))
    # Round icon: the full-bleed artwork clipped to a circle.
    mask = Image.new('L', (s * 4, s * 4), 0)
    from PIL import ImageDraw
    ImageDraw.Draw(mask).ellipse((0, 0, s * 4 - 1, s * 4 - 1), fill=255)
    rnd = full.resize((s, s), Image.LANCZOS)
    rnd.putalpha(mask.resize((s, s), Image.LANCZOS))
    rnd.save(os.path.join(folder, 'ic_launcher_round.png'))
    # Adaptive icon foreground: 108dp, the maskable artwork keeps its own safe zone.
    f = round(108 * k)
    full.resize((f, f), Image.LANCZOS).save(os.path.join(folder, 'ic_launcher_foreground.png'))

with open(os.path.join(RES, 'values', 'ic_launcher_background.xml'), 'w') as fh:
    fh.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#13213F</color>\n</resources>\n')

# Splash screens: the icon centred on the background colour, same sizes as Capacitor's.
for root, _, files in os.walk(RES):
    for name in files:
        if name == 'splash.png':
            p = os.path.join(root, name)
            w, h = Image.open(p).size
            img = Image.new('RGBA', (w, h), BG)
            s = min(w, h) // 3
            img.alpha_composite(icon.resize((s, s), Image.LANCZOS), ((w - s) // 2, (h - s) // 2))
            img.convert('RGB').save(p)

# Windows icon for the Electron app.
os.makedirs(os.path.join(ROOT, 'app', 'electron'), exist_ok=True)
icon.save(os.path.join(ROOT, 'app', 'electron', 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
icon.save(os.path.join(ROOT, 'app', 'electron', 'icon.png'))
print('icons written')
