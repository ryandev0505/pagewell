# Makes the regular weight of 思源宋體 and 思源宋体 (Noto Serif TC and SC), which Chinese books
# are set in, as fonts of that one weight:
#   build/fonts/<package>-400/<package>-<slice>-400-normal.woff2
#   build/fonts/regular.json    what they were made from, for scripts/copy-fonts.mjs
# The npm packages have them as variable fonts, whose every glyph is worked out anew from its
# lightest weight. A chapter uses thousands of glyphs: with these a long book opens in about
# three quarters of the time. The outlines are the same (rounded to a thousandth of an em),
# and so is all else in the files. The slices for Latin, Greek and Cyrillic letters stay as they
# are: their widths would be rounded too, and lines could break elsewhere. The fonts are under
# the SIL Open Font License 1.1, as the packages are.
#
# Needs fontTools, Node and the npm packages installed. Run from the repository's root, again
# when a package has a new version of its font (scripts/copy-fonts.mjs says so):
#   pip install fonttools==4.69.1
#   python scripts/make-regular-serif.py
import glob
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
from fontTools.ttLib import TTFont  # noqa: E402
from fontTools.varLib import instancer  # noqa: E402


def make(job):
    path, out = job
    # (keeping its own time stamp: the same input makes the same files)
    font = TTFont(path, recalcTimestamp=False)
    regular = instancer.instantiateVariableFont(font, {'wght': WEIGHT})
    regular.flavor = 'woff2'
    regular.save(out)
    return os.path.getsize(out)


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
        slices = [path for path in sorted(glob.glob(os.path.join(source, 'files', '*-wght-normal.woff2'))) if re.search(r'-\d+-wght-normal\.woff2$', path)]
        jobs = [(path, os.path.join(folder, os.path.basename(path).replace('-wght-', f'-{WEIGHT}-'))) for path in slices]
        with ProcessPoolExecutor(8) as pool:
            sizes = list(pool.map(make, jobs))
        with open(os.path.join(source, 'metadata.json'), encoding='utf-8') as f:
            # (copy-fonts.mjs checks it: they stand in for the slices of one version)
            manifest['packages'][package] = {'version': json.load(f)['version'], 'files': len(sizes), 'bytes': sum(sizes)}
    with open(os.path.join(OUT, 'regular.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(manifest, f, indent=2)
        f.write('\n')
    print(json.dumps(manifest, indent=2))


if __name__ == '__main__':
    main()
