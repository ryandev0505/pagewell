# Makes the regular weight of 思源宋體 and 思源宋体 (Noto Serif TC and SC), which Chinese books
# are set in, as fonts of that one weight, in build/fonts/<package>-400:
#   <package>-han-400.ttf.br            every Chinese character of the package, in one font
#   <package>-<slice>-400-normal.woff2  what else a slice of the package has (marks, kana, bopomofo)
#   <package>-blank.woff2               a font in which each of those characters is the same
#                                       blank, as wide and as high: a chapter is laid out in it
#                                       as in the font itself, before that is read
# and build/fonts/regular.json, what each holds and what they were made from, for
# scripts/copy-fonts.mjs.
#
# The npm packages have them as variable fonts, whose every glyph is worked out anew from its
# lightest weight, and in a hundred slices. A chapter uses thousands of glyphs, of nearly every
# slice: to read them took as long as all else before its first page. The outlines are the same
# (rounded to a thousandth of an em), and so is all else in the files. The marks stay in their
# slices: a pair of them closes up (the font's chws and halt) only where one file draws both, so
# that in one font the lines would break elsewhere; nothing in the font pairs a Chinese character.
# The font of the characters is not compressed (but here, with Brotli): it is read in 10 ms, and
# as WOFF2 in 55. The slices for Latin, Greek and Cyrillic letters stay as they are: their widths
# would be rounded too. The fonts are under the SIL Open Font License 1.1, as the packages are.
#
# Needs fontTools, Node and the npm packages installed. Run from the repository's root, again
# when a package has a new version of its font (scripts/copy-fonts.mjs says so):
#   pip install fonttools==4.69.1
#   python scripts/make-regular-serif.py
import io
import json
import os
import re
import shutil
import subprocess
import sys
import types
from concurrent.futures import ProcessPoolExecutor

PACKAGES = ['noto-serif-tc', 'noto-serif-sc']
WEIGHT = 400
OUT = os.path.join('build', 'fonts')


def node(code, data=b''):
    done = subprocess.run(['node', '-e', code], input=data, capture_output=True)
    if done.returncode:
        raise RuntimeError(done.stderr.decode(errors='replace')[-500:])
    return done.stdout


READ = "const z = require('zlib'), c = []; process.stdin.on('data', (d) => c.push(d)).on('end', () => { const b = Buffer.concat(c); process.stdout.write("


def compress(data, mode=2):
    params = f'[z.constants.BROTLI_PARAM_MODE]: {mode}, [z.constants.BROTLI_PARAM_QUALITY]: 11, [z.constants.BROTLI_PARAM_SIZE_HINT]: b.length'
    return node(READ + f'z.brotliCompressSync(b, {{ params: {{ {params} }} }})) }})', data)


class Decompressor:
    finished = False

    def process(self, data, output_buffer_limit=0):
        self.finished = True
        return node(READ + f'z.brotliDecompressSync(b, {{ maxOutputLength: {output_buffer_limit or 1 << 28} }})) }})', data)

    def is_finished(self):
        return self.finished


# fontTools reads and writes WOFF2 with the brotli package: Node's own Brotli does it here, so
# that there is one thing less to install
sys.modules['brotli'] = types.SimpleNamespace(MODE_GENERIC=0, MODE_TEXT=1, MODE_FONT=2, compress=compress, Decompressor=Decompressor)

import fontTools  # noqa: E402
from fontTools import subset  # noqa: E402
from fontTools.ttLib import TTFont  # noqa: E402
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable  # noqa: E402
from fontTools.ttLib.tables._g_l_y_f import Glyph  # noqa: E402
from fontTools.varLib import instancer  # noqa: E402


def is_han(code):
    """A Chinese character: CJK Unified and Compatibility Ideographs, and 〇. (々 has a pair of marks' spacing.)"""
    return 0x3400 <= code <= 0x4DBF or 0x4E00 <= code <= 0x9FFF or 0xF900 <= code <= 0xFAFF or 0x20000 <= code <= 0x3FFFF or code == 0x3007


def slices_of(source):
    """The package's numbered slices: number → its code points, by its unicode-range."""
    with open(os.path.join(source, 'wght.css'), encoding='utf-8') as f:
        css = f.read()
    slices = {}
    for rule in re.findall(r'@font-face\s*\{[^}]*\}', css):
        number = re.search(r'-(\d+)-wght-normal\.woff2', rule)
        if not number:
            continue
        codes = slices[int(number.group(1))] = set()
        for part in re.search(r'unicode-range:\s*([^;]+);', rule).group(1).split(','):
            lo, _, hi = part.strip()[2:].partition('-')
            codes.update(range(int(lo, 16), int(hi or lo, 16) + 1))
    return slices


def unicode_range(codes):
    """CSS unicode-range for a list of code points, consecutive ones as ranges."""
    parts = []
    for code in sorted(codes):
        if parts and parts[-1][1] == code - 1:
            parts[-1][1] = code
        else:
            parts.append([code, code])
    return ', '.join(f'U+{lo:04X}' if lo == hi else f'U+{lo:04X}-{hi:04X}' for lo, hi in parts)


def regular(job):
    """A slice's font at the regular weight, as the bytes of a file."""
    path, number = job
    # (keeping its own time stamp: the same input makes the same files)
    font = instancer.instantiateVariableFont(TTFont(path, recalcTimestamp=False), {'wght': WEIGHT})
    font.flavor = None
    out = io.BytesIO()
    font.save(out)
    return number, out.getvalue()


def opened(data):
    return TTFont(io.BytesIO(data), recalcTimestamp=False)


def cut(font, codes):
    """The font's glyphs for these code points, with what its features do to them."""
    options = subset.Options()
    options.layout_features = ['*']
    options.name_IDs = ['*']
    options.name_languages = ['*']
    options.notdef_outline = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=codes)
    subsetter.subset(font)


def set_cmap(font, cmap):
    """Gives a font these characters (code point → glyph name)."""
    tables = []
    for platform, encoding, kind in ((0, 3, 4), (3, 1, 4), (3, 10, 12)):
        codes = {code: name for code, name in cmap.items() if kind == 12 or code < 0x10000}
        table = CmapSubtable.newSubtable(kind)
        table.platformID, table.platEncID, table.language, table.cmap = platform, encoding, 0, codes
        tables.append(table)
    font['cmap'].tables = tables


def joined(fonts, slices):
    """One font with the Chinese characters of them all, and its characters."""
    first = next(number for number, codes in slices.items() if 0x4E00 in codes)
    font = opened(fonts[first])
    cut(font, [code for code in slices[first] if is_han(code)])
    order, glyf = list(font.getGlyphOrder()), font['glyf']
    cmap = dict(font.getBestCmap())
    found = {}
    for number, codes in slices.items():
        if number != first:
            part = opened(fonts[number])
            have = part.getBestCmap()
            found.update({code: (part, have[code]) for code in codes if is_han(code) and code in have})
    for code, (part, glyph) in sorted(found.items()):
        name = f'u{code:04X}'
        if part['glyf'][glyph].isComposite():
            raise RuntimeError(f'U+{code:04X} is made of other glyphs')
        order.append(name)
        glyf.glyphs[name] = part['glyf'][glyph]
        font['hmtx'].metrics[name] = part['hmtx'][glyph]
        font['vmtx'].metrics[name] = part['vmtx'][glyph]
        cmap[code] = name
    font.setGlyphOrder(order)
    glyf.glyphOrder = order
    set_cmap(font, cmap)
    em = font['head'].unitsPerEm
    if any(font[table][name][0] != em for table in ('hmtx', 'vmtx') for name in cmap.values()):
        raise RuntimeError('a Chinese character is not an em wide and high: blank() needs them to be')
    return font, sorted(cmap)


def blank(data, codes):
    """
    That font with one blank for all its characters: the same metrics, and nothing to draw. (But
    for 一, which has a blank of its own: a book can have it set closer in vertical lines, vpal.)
    """
    font = opened(data)
    em = font['head'].unitsPerEm
    one = font.getBestCmap()[0x4E00]
    font['GPOS'].ensureDecompiled(recurse=True)
    for table in ('GSUB', 'GDEF', 'STAT'):
        if table in font:
            del font[table]
    nothing = Glyph()
    nothing.numberOfContours = 0
    glyf, names = font['glyf'], ['.notdef', 'blank', one]
    glyf.glyphs = {'.notdef': glyf['.notdef'], 'blank': nothing, one: nothing}
    for table in ('hmtx', 'vmtx'):
        font[table].metrics = {'.notdef': font[table]['.notdef'], 'blank': (em, 0), one: (em, 0)}
    font.setGlyphOrder(names)
    glyf.glyphOrder = names
    set_cmap(font, {code: one if code == 0x4E00 else 'blank' for code in codes})
    # (told from the font by its name, as in the tests)
    for record in font['name'].names:
        if record.nameID in (1, 3, 4, 6, 16):
            record.string = 'FolioBlank' if record.nameID == 6 else 'Folio Blank'
    return font


def main():
    manifest = {
        'weight': WEIGHT,
        'tools': {'fontTools': fontTools.version, 'brotli': f"Node's, {node('process.stdout.write(process.versions.brotli)').decode()}"},
        'packages': {},
    }
    for package in PACKAGES:
        source = os.path.join('node_modules', '@fontsource-variable', package)
        folder = os.path.join(OUT, f'{package}-{WEIGHT}')
        shutil.rmtree(folder, ignore_errors=True)
        os.makedirs(folder)
        slices = slices_of(source)
        with ProcessPoolExecutor(8) as pool:
            fonts = dict(pool.map(regular, [(os.path.join(source, 'files', f'{package}-{number}-wght-normal.woff2'), number) for number in slices]))

        font, han = joined(fonts, slices)
        out = io.BytesIO()
        font.save(out)
        name = f'{package}-han-{WEIGHT}.ttf'
        with open(os.path.join(folder, f'{name}.br'), 'wb') as f:
            f.write(compress(out.getvalue()))
        faces = [{'file': name, 'unicodeRange': unicode_range(han)}]

        nothing = blank(out.getvalue(), han)
        nothing.flavor = 'woff2'
        nothing.save(os.path.join(folder, f'{package}-blank.woff2'))

        for number, codes in slices.items():
            part = opened(fonts[number])
            rest = [code for code in codes if not is_han(code) and code in part.getBestCmap()]
            if not rest:
                continue
            cut(part, rest)
            part.flavor = 'woff2'
            name = f'{package}-{number}-{WEIGHT}-normal.woff2'
            part.save(os.path.join(folder, name))
            faces.append({'file': name, 'unicodeRange': unicode_range(rest)})

        with open(os.path.join(source, 'metadata.json'), encoding='utf-8') as f:
            # (copy-fonts.mjs checks it: they stand in for the slices of one version)
            manifest['packages'][package] = {'version': json.load(f)['version'], 'blank': f'{package}-blank.woff2', 'faces': faces}
        print(package, len(han), 'characters;', len(faces) - 1, 'slices with others;', sum(os.path.getsize(os.path.join(folder, file)) for file in os.listdir(folder)), 'bytes')
    with open(os.path.join(OUT, 'regular.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(manifest, f, indent=2)
        f.write('\n')


if __name__ == '__main__':
    main()
