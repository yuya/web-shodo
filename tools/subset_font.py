#!/usr/bin/env python3
"""UI typeface: a subset of 夜永オールド明朝 (SIL OFL 1.1) with only the characters this site's own text uses.

Run after changing UI wording:  python3 tools/subset_font.py
Needs: pip install fonttools brotli

OFL notes: a subset is a "Modified Version", so it may not keep the Reserved Font Name ("夜永" / "Yonaga")
as its primary name -> it is renamed "WebShodo Mincho" / "Web書道明朝". The copyright notice stays in the
name table and public/fonts/OFL.txt is served next to the files.
"""
import glob, os, re, sys
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'fonts-src', 'yonaga')
OUT = os.path.join(ROOT, 'public', 'fonts')
FAMILY_EN, FAMILY_JA = 'WebShodo Mincho', 'Web書道明朝'

def site_text():
    files = glob.glob(os.path.join(ROOT, 'src', '*.js')) + [os.path.join(ROOT, 'src', 'index.html')]
    files += [f for f in glob.glob(os.path.join(ROOT, 'public', '*.html')) if not f.endswith('index.html')]
    files += glob.glob(os.path.join(ROOT, 'functions', '**', '*.js'), recursive=True)
    text = ''
    for f in files:
        with open(f, encoding='utf-8') as fh: text += fh.read()
    return text

def charset():
    chars = set(site_text())
    chars |= {chr(c) for c in range(0x20, 0x7f)}            # ASCII
    chars |= {chr(c) for c in range(0x3000, 0x3040)}        # 句読点・括弧
    chars |= {chr(c) for c in range(0x3041, 0x3097)}        # ひらがな
    chars |= {chr(c) for c in range(0x30a0, 0x3100)}        # カタカナ
    chars |= {chr(c) for c in range(0xff01, 0xff5f)}        # 全角英数記号
    chars |= set('年月日時分秒画件枚回目前後上下左右中大小新古今')
    return ''.join(sorted(c for c in chars if ord(c) >= 0x20 and not (0xd800 <= ord(c) <= 0xdfff)))

def rename(font, style):
    name = font['name']
    full = f'{FAMILY_EN} {style}'
    for rec in list(name.names):
        if rec.nameID in (1, 3, 4, 6, 16, 17):
            name.removeNames(nameID=rec.nameID)
    for (nid, val) in ((1, FAMILY_EN), (2, style), (3, f'{FAMILY_EN.replace(" ", "")}-{style};subset'), (4, full), (6, f'{FAMILY_EN.replace(" ", "")}-{style}'), (16, FAMILY_EN), (17, style)):
        name.setName(val, nid, 3, 1, 0x409)
    name.setName(FAMILY_JA, 1, 3, 1, 0x411); name.setName(f'{FAMILY_JA} {style}', 4, 3, 1, 0x411)
    # keep the copyright (0) and license (13, 14); note what this file is
    name.setName('Subset of Yonaga Old Mincho by ichi (SIL OFL 1.1), renamed as required by the OFL, for web-shodo.yuya.im', 10, 3, 1, 0x409)

def main():
    text = charset()
    os.makedirs(OUT, exist_ok=True)
    # one step heavier than the names say: the page's normal text (400) uses the Bold cut and its bold
    # (700) the Black cut — the Regular is too thin on a phone screen
    for style, weight, cut in (('Regular', 400, 'Bold'), ('Bold', 700, 'Black')):
        src = os.path.join(SRC, f'YonagaOldMincho-{cut}.ttf')
        opts = subset.Options(); opts.flavor = 'woff2'; opts.layout_features = ['*']; opts.name_IDs = ['*']; opts.name_languages = ['*']; opts.notdef_outline = True
        font = TTFont(src)
        sub = subset.Subsetter(opts); sub.populate(text=text); sub.subset(font)
        rename(font, style)
        dst = os.path.join(OUT, f'webshodo-mincho-{weight}.woff2')
        font.flavor = 'woff2'; font.save(dst)
        print(f'{dst}: {os.path.getsize(dst) // 1024} KB, {len(text)} chars')
    with open(os.path.join(SRC, 'ofLicense.txt'), encoding='utf-8') as fh: lic = fh.read()
    with open(os.path.join(OUT, 'OFL.txt'), 'w', encoding='utf-8') as fh:
        fh.write('Web書道明朝 (WebShodo Mincho) — webshodo-mincho-400.woff2 / webshodo-mincho-700.woff2\n'
                 'A subset of 夜永オールド明朝 (Yonaga Old Mincho) Bold / Black by イチ (ichi), https://branch-nuts.booth.pm/\n'
                 'which is based on ZEN Old Mincho (A-1 Corporation) and Source Han Serif (Adobe / Google).\n'
                 'Renamed because "夜永" / "Yonaga" is a Reserved Font Name. Full original fonts: fonts-src/yonaga/ in the source repository.\n\n'
                 'Copyright (c) 2023, ichi, with Reserved Font Name \'Yonaga\'.\n\n' + lic)

if __name__ == '__main__':
    main()
