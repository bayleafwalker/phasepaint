"""Generate a decoder-free, reproducible offline compatibility archive."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile
import zipfile
import zlib

from check import check
from invalid import editions

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'independent'))
from bench_camera import FIXTURES, SAMPLES, paths
import bounds
import request


def spec(path, start=None, end=None):
    text = Path(path).read_text(encoding="utf-8")
    if start:
        text = text[text.index(start):]
    if end:
        text = text[:text.index(end)]
    return re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', text).strip() + '\n'


def corrected(record, offset, word):
    buf = bytearray(record)
    struct.pack_into("<I", buf, offset, word)
    struct.pack_into("<I", buf, len(buf)-4, zlib.crc32(buf[:-4]))
    return bytes(buf)


def corpus(root, source):
    rows = []
    for name, fmt in [('lfb', 'LFB1'), ('lfd', 'LFD1'), ('pn', 'PN01'),
                      ('qfp1', 'QFP1'), ('qfp2', 'QFP2')]:
        wire = (source / (name+'.pp')).read_bytes()
        (root / (fmt+'.pp')).write_bytes(wire)
        edition = request.decode(wire)

        def case(label, record, reason=None):
            prefix = fmt+'-'+label
            req = prefix+'.pr'
            (root / req).write_bytes(record)
            row = dict(format=fmt, painting=fmt+'.pp', request=req)
            if reason:
                row.update(reject=reason)
            else:
                result = subprocess.run(['sdk/native/out/mole', root / row['painting'], '--request',
                                         root / req], capture_output=True, check=True, timeout=30)
                w, h = struct.unpack_from('<II', record, 36)
                row.update(width=w, height=h, pixels=prefix+'.rgba', events=result.stderr.decode().splitlines())
                (root / row['pixels']).write_bytes(result.stdout)
                row.update(frame=bounds.work(edition, record, playback=False),
                           playback=bounds.work(edition, record),
                           fit=bounds.fit(edition, record, outputBytes=4096).hex())
            rows.append(row)

        held = (source / (name+'-288.pr')).read_bytes()
        free = (source / (name+'-1.resume')).read_bytes()
        case('last', (source / (name+'-18446744073709551615.pr')).read_bytes())
        case('bound', held)
        case('partial', (source / (name+'-97.resume')).read_bytes())
        case('before', free)
        case('start', corrected(free, 12, 288))
        case('end', corrected(free, 12, 300))
        case('small', corrected(corrected(free, 36, 32), 40, 32))
        case('bad-crc', free[:-1]+bytes([free[-1]^1]), 'damaged request checksum')
        case('other', corrected(free, 4, zlib.crc32(wire)^1), 'wrong edition')
        case('outside', corrected(free, 20, 0xffffffff), 'world rectangle overflow')
        case('wide', corrected(free, 36, 3441), 'oversized destination')
        if len(held) >= 160:
            case('denominator', corrected(held, 96, 0), 'zero denominator')
            case('order', corrected(held[:44]+held[100:156]+held[44:100]+held[156:], 12, 288),
                 'out-of-order holds')
        for label, reason, bad in editions(fmt, wire):
            prefix = fmt+'-media-'+label
            req = corrected(corrected(free, 4, zlib.crc32(bad)), 8, len(bad))
            (root / (prefix+'.pp')).write_bytes(bad)
            (root / (prefix+'.pr')).write_bytes(req)
            rows.append(dict(format=fmt, painting=prefix+'.pp', request=prefix+'.pr',
                             reject=reason, stage='media'))
    for row in rows:
        row['inputs'] = [hashlib.sha256((root / row[field]).read_bytes()).hexdigest()
                         for field in ('painting', 'request')]
    (root / 'cases.json').write_text(json.dumps(rows, indent=2)+'\n', encoding='utf-8')


def cameras(root):
    rows = []
    for label, name in zip(('light', 'lift', 'mole'), FIXTURES):
        wire = Path(name).read_bytes()
        painting = 'camera-' + label + '.qfp.gz'
        (root/painting).write_bytes(wire)
        edition = request.decode(wire)
        fmt = zlib.decompress(wire, 31)[:4].decode('ascii')
        digest = hashlib.sha256(wire).hexdigest()
        for path, views in paths():
            for i, (crop, size) in enumerate(views):
                sample = SAMPLES[i]
                filename = f'camera-{label}-{path}-{i:02}.pr'
                record = edition.save(sample, crop=crop, size=size)
                (root/filename).write_bytes(record)
                expected = edition.program._full(sample, crop, size)
                if edition.evaluate(record) != (expected, ()):
                    raise ValueError(f'{filename}: Python projection mismatch')
                rows.append(dict(format=fmt, painting=painting, request=filename,
                                 path=path, step=i, width=size[0], height=size[1],
                                 inputs=[digest, hashlib.sha256(record).hexdigest()],
                                 rgba256=hashlib.sha256(expected).hexdigest()))
    (root/'cameras.json').write_text(json.dumps(rows, indent=2)+'\n', encoding='utf-8')


def build(output, browser):
    with tempfile.TemporaryDirectory() as work:
        source, root = Path(work)/'source', Path(work)/'kit'
        source.mkdir()
        root.mkdir()
        subprocess.run(['node', '--input-type=module', '-e',
                        "import {fixtures} from './sdk/portable-check.mjs';fixtures(process.argv[1])",
                        source], check=True)
        corpus(root, source)
        cameras(root)
        print('cameras', check(root, ['sdk/native/out/mole', '{painting}', '--request', '{request}'],
                               compare='cameras'))
        subprocess.run(['node', 'sdk/corpus/regions.mjs', root], check=True)
        for file in ('README.md', 'check.py', 'check-regions.py', 'LICENSE'):
            path = Path(file) if file == 'LICENSE' else Path('sdk/corpus')/file
            (root/file).write_bytes(path.read_bytes())
        for reader in (['sdk/native/out/mole'], [sys.executable, '-B', 'sdk/independent/regions.py']):
            subprocess.run([sys.executable, '-B', root/'check-regions.py', *reader], check=True)
        docs = {
            'PI01': spec('sdk/panorama/README.md', '### PI01 directory and pages', '### Serve regions'),
            'PLAYBACK': spec('sdk/media/PLAYBACK.md'),
            'PP01': spec('sdk/media/README.md', '## PP01 binary layout', 'Run `node sdk/media'),
            'PR01': spec('sdk/media/PR01.md', '## Wire contract', 'Run `sdk/native'),
            'QFP': spec('sdk/media/QFP.md'),
            'LFB1': spec('sdk/media/LFB1.md', end='## Reproduction vectors'),
            'LFD1': spec('blood-native/transport/README.md', '## Wire contract and checks', 'The offline tool'),
            'PN01': spec('sdk/panorama/README.md', '## Wire contract', ' See [viewport deadlines]'),
        }
        for key, text in docs.items():
            (root/(key+'.md')).write_text(text, encoding='utf-8')
        for cmd in (['sdk/native/out/mole', '{painting}', '--request', '{request}'],
                    [sys.executable, '-B', 'sdk/independent/request.py', '{painting}', '{request}', '--with-events']):
            print(cmd[0], check(root, cmd))
        for mode, option in [('frame','--inspect'), ('playback','--inspect-playback'), ('fit','--fit')]:
            cmd = ['sdk/native/out/mole', '{painting}', option, '--from', '{request}']
            if mode == 'fit':
                cmd.extend(['--output-bytes', '4096'])
            print(mode, check(root, cmd, compare=mode))
        if browser:
            subprocess.run(['node', 'sdk/corpus/browser.mjs', root], check=True)
        with zipfile.ZipFile(output, 'x') as out:
            for path in sorted(root.iterdir()):
                info = zipfile.ZipInfo('phasepaint-v2/'+path.name)
                info.external_attr = 0o100644 << 16
                out.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output')
    parser.add_argument('--browser', action='store_true')
    args = parser.parse_args()
    build(args.output, args.browser)
