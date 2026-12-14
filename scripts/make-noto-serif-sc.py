# Makes the files of 思源宋体 (Noto Serif SC) that Pagewell adds to the slices of it that
# @fontsource-variable/noto-serif-sc ships, and that scripts/copy-fonts.mjs copies into the
# app with them:
#   build/fonts/noto-serif-sc-punctuation.woff2  every punctuation mark Simplified text sets
#                                                 in it, in one file (see PUNCTUATION)
#   build/fonts/noto-serif-sc-rare-N.woff2        the characters of GBK and Big5 (and their
#                                                 Simplified forms) the package's slices lack
#   build/fonts/noto-serif-sc.json                what each file holds, for copy-fonts.mjs
# They are cut from Google Fonts' own file of the font, the one the package's slices are cut
# from (the same version, 2.003), with its outlines, its weights (200 to 900) and its
# OpenType features. The font is under the SIL Open Font License 1.1, as the package is.
#
# Needs fontTools and Brotli, and the npm packages installed. The files in build/fonts were
# made with fontTools 4.69.1 and Brotli 1.2.1 (the manifest records them): other versions
# may cut and compress the same glyphs into other bytes. Run from the repository's root:
#   pip install fonttools==4.69.1 brotli==1.2.1
#   python scripts/make-noto-serif-sc.py
import hashlib
import json
import os
import re
import sys
import urllib.request

import brotli
import fontTools
from fontTools import subset
from fontTools.ttLib import TTFont

SOURCE = 'https://raw.githubusercontent.com/google/fonts/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/notoserifsc/NotoSerifSC%5Bwght%5D.ttf'
SOURCE_SHA256 = '050080d9255a86808f2945bffac582b31ef32bc36411ce29563b4961670c66f9'
CACHE = os.path.join('.cache', 'fonts', 'NotoSerifSC[wght].ttf')
OUT = os.path.join('build', 'fonts')
RARE_FILES = 8
PACKAGE = os.path.join('node_modules', '@fontsource-variable', 'noto-serif-sc')
OPENCC = os.path.join('node_modules', 'opencc-js', 'dist', 'esm-lib', 'dict')

# The marks of Simplified Chinese text (GB/T 15834): the font's slices spread them over a
# dozen files, and a browser closes up a pair of them (？” ：“ 。”, the font's chws and halt)
# only where one file draws both. ‘’ too, which quote inside “” in Simplified text.
PUNCTUATION = [
    (0x00B7, 0x00B7),  # ·
    (0x2014, 0x2015),  # — ―
    (0x2018, 0x2019),  # ‘ ’
    (0x201C, 0x201D),  # “ ”
    (0x2025, 0x2027),  # ‥ … ‧
    (0x3001, 0x3002),  # 、 。
    (0x3008, 0x3011),  # 〈〉《》「」『』【】
    (0x3014, 0x3017),  # 〔〕〖〗
    (0xFF01, 0xFF01),  # ！
    (0xFF08, 0xFF09),  # （）
    (0xFF0C, 0xFF0C),  # ，
    (0xFF0E, 0xFF0E),  # ．
    (0xFF1A, 0xFF1B),  # ：；
    (0xFF1F, 0xFF1F),  # ？
    (0xFF3B, 0xFF3B),  # ［
    (0xFF3D, 0xFF3D),  # ］
    (0xFF5B, 0xFF5B),  # ｛
    (0xFF5D, 0xFF5E),  # ｝～
]


def fetch_source():
    """Google Fonts' file of the font, downloaded once and checked."""
    if not os.path.exists(CACHE):
        os.makedirs(os.path.dirname(CACHE), exist_ok=True)
        with urllib.request.urlopen(SOURCE) as response, open(CACHE + '.part', 'wb') as out:
            out.write(response.read())
        os.replace(CACHE + '.part', CACHE)
    with open(CACHE, 'rb') as f:
        digest = hashlib.sha256(f.read()).hexdigest()
    if digest != SOURCE_SHA256:
        sys.exit(f'{CACHE}: SHA-256 {digest}, not {SOURCE_SHA256}')


def load():
    """The font, whole (subsetting cuts a font in place), keeping its own time stamp: the
    same input makes the same files."""
    return TTFont(CACHE, recalcTimestamp=False)


def is_han(code):
    """A Han character: CJK Unified Ideographs (and Extension A) or a Compatibility Ideograph."""
    return 0x3400 <= code <= 0x4DBF or 0x4E00 <= code <= 0x9FFF or 0xF900 <= code <= 0xFAFF


def encoding_characters(encoding, leads, trails):
    """The Han characters a double-byte encoding has."""
    found = set()
    for lead in leads:
        for trail in trails:
            try:
                text = bytes([lead, trail]).decode(encoding)
            except UnicodeDecodeError:
                continue
            if len(text) == 1 and is_han(ord(text)):
                found.add(ord(text))
    return found


def package_characters():
    """The code points the package's slices of the font hold, by their unicode-ranges."""
    with open(os.path.join(PACKAGE, 'wght.css'), encoding='utf-8') as f:
        css = f.read()
    codes = set()
    for ranges in re.findall(r'unicode-range:\s*([^;]+);', css):
        for part in ranges.split(','):
            lo, _, hi = part.strip()[2:].partition('-')
            codes.update(range(int(lo, 16), int(hi or lo, 16) + 1))
    return codes


def simplified_characters():
    """
    The characters OpenCC gives for a Traditional one (TSCharacters, the reader's converter),
    within the Basic Multilingual Plane (the reader keeps a text whose length a conversion
    changes as it was): some are no character of GBK (騧 to 䯄).
    """
    with open(os.path.join(OPENCC, 'TSCharacters.js'), encoding='utf-8') as f:
        table = re.search(r'"([^"]*)"', f.read()).group(1)
    codes = set()
    for entry in table.split('|'):
        target = entry.split(' ')[1]
        if len(target) == 1:
            codes.add(ord(target))
    return codes


def rare_characters(cmap):
    """
    The Han characters of GBK and Big5 (proper: its frequent and less frequent characters),
    and the Simplified ones the reader converts Big5's to, that the font has and the package's
    slices lack: a Traditional book's rare characters, shown in Simplified (騄駬, 駃騠), and
    those of a Simplified book. The package holds 12,333 of the font's 27,938 Han characters:
    西遊記 shown in Simplified had 674 characters (104 of them different) set in another face
    (宋体), and Noto Serif TC lacks half of them too.
    """
    gbk = encoding_characters('gbk', range(0x81, 0xFF), [*range(0x40, 0x7F), *range(0x80, 0xFF)])
    big5 = encoding_characters('big5', [*range(0xA4, 0xC7), *range(0xC9, 0xFA)], [*range(0x40, 0x7F), *range(0xA1, 0xFF)])
    have = package_characters()
    return sorted(code for code in gbk | big5 | simplified_characters() if is_han(code) and code in cmap and code not in have)


def unicode_range(codes):
    """CSS unicode-range for a list of code points, consecutive ones as ranges."""
    parts = []
    for code in sorted(codes):
        if parts and parts[-1][1] == code - 1:
            parts[-1][1] = code
        else:
            parts.append([code, code])
    return ', '.join(f'U+{lo:04X}' if lo == hi else f'U+{lo:04X}-{hi:04X}' for lo, hi in parts)


def write_subset(codes, name):
    """The font's glyphs for these code points (and what its features turn them into), as woff2."""
    options = subset.Options()
    options.flavor = 'woff2'
    options.layout_features = ['*']
    options.name_IDs = ['*']
    options.name_languages = ['*']
    options.notdef_outline = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=codes)
    part = load()
    subsetter.subset(part)
    path = os.path.join(OUT, name)
    subset.save_font(part, path, options)
    return {'file': name, 'unicodeRange': unicode_range(codes), 'bytes': os.path.getsize(path)}


def main():
    fetch_source()
    font = load()
    cmap = font.getBestCmap()
    version = font['name'].getDebugName(5)
    with open(os.path.join(PACKAGE, 'metadata.json'), encoding='utf-8') as f:
        package = json.load(f)['version']
    os.makedirs(OUT, exist_ok=True)
    punctuation = [code for lo, hi in PUNCTUATION for code in range(lo, hi + 1) if code in cmap]
    rare = rare_characters(cmap)
    # in a few files, so that a page loads only the part of them its characters are in
    size = -(-len(rare) // RARE_FILES)
    manifest = {
        'source': SOURCE,
        'sha256': SOURCE_SHA256,
        'version': version,
        # the Google Fonts version of the font the package's slices are cut from: the files
        # here are cut to go with them (copy-fonts.mjs checks it)
        'package': package,
        # what cut and compressed them: a regeneration matches byte for byte with these
        'tools': {'fontTools': fontTools.version, 'brotli': brotli.__version__},
        'punctuation': write_subset(punctuation, 'noto-serif-sc-punctuation.woff2'),
        'rare': [write_subset(rare[i : i + size], f'noto-serif-sc-rare-{i // size + 1}.woff2') for i in range(0, len(rare), size)],
    }
    with open(os.path.join(OUT, 'noto-serif-sc.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


main()
