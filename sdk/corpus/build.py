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


def compact(root):
    # The first and last runs overlap. At sample 7 the last shift
    # becomes zero, exposing the earlier off-camera read again.
    def words(*values):
        return struct.pack(f'<{len(values)}I', *values)
    plate = bytearray(words(0xff001122) * (1720*720))
    for y, colour in [(1, 0xff776655), (2, 0xffaabbcc)]:
        struct.pack_into('<I', plate, 4*(y*1720+9), colour)
    runs = [358*1720+9, 1, 0]
    runs += [500*1720+9, 1, 0]*31 + [358*1720+9, 1, 1]
    raw = (words(0x31504651,1720,720,384,0,0) + plate + bytes(384*4) +
           b'LIFT' + words(2,33) + words((-357*1720) & 0xffffffff)*384 +
           words((-356*1720) & 0xffffffff)*7 + bytes(377*4) + words(*runs))
    pack = zlib.compressobj(9, zlib.DEFLATED, 31)
    (root/'grid.qfp.gz').write_bytes(pack.compress(raw)+pack.flush())
    rows = []
    def add(name, painting, crop, size, cells, passes, sample=0, cap=19814400, short=False):
        wire = (root/painting).read_bytes()
        e = request.decode(wire)
        record = e.save(sample, crop=crop, size=size)
        (root/f'grid-{name}.pr').write_bytes(record)
        spans = e.program.work['maxSpans']*passes-int(short)
        policy = dict(maxGridPixels=cells, maxGridStrips=passes)
        row = dict(name=name, painting=painting, painting256=hashlib.sha256(wire).hexdigest(),
                   request256=hashlib.sha256(record).hexdigest(), cells=cells, passes=passes,
                   spans=spans, bytes=cap)
        rows.append(row)
        try:
            fit = bounds.fit(e, record, **policy, outputBytes=cap, maxSpans=spans)
        except ValueError as exc:
            if str(exc) != 'work budget exceeded' or not (short or cap<4):
                raise
            row['reject'] = 'spans' if short else 'outputBytes'
            return
        if short or cap<4:
            raise ValueError('expected budget refusal')
        q = e.restore(fit)
        pixels = e.program._full(sample, crop, q.size)
        if painting == 'grid.qfp.gz':
            # 9x5 source crop, displaced centre displayed at 3x scale.
            if struct.unpack_from('<I',pixels,4*(7*27+13))[0] != (0xffaabbcc if sample<7 else 0xff776655):
                raise ValueError('off-camera displacement mismatch')
        row.update(fit=fit.hex(),work=bounds.work(e,fit,**policy),rgba256=hashlib.sha256(pixels).hexdigest())

    for name, sample in [('across',6), ('stationary',7), ('short-work',6)]:
        add(name,'grid.qfp.gz',(5,356,9,5),(27,15),18,4,sample,short=name=='short-work')
    lift, mole = 'camera-lift.qfp.gz', 'camera-mole.qfp.gz'
    for name, passes in [('strict',1), ('split',2)]:
        add(name,lift,(1600,650,97,48),(3440,1440),4608,passes,2**64-1)
    add('partial',mole,(0,0,17,5),(17,5),48,2)
    add('short-row',mole,(0,0,17,5),(17,5),16,64)
    add('one-pixel',mole,(0,0,1720,720),(3440,1440),1,1,cap=4)
    add('short-output',mole,(0,0,1,1),(1,1),1,1,cap=3)
    add('overview',lift,(0,0,1720,720),(501,213),4608,24,617)
    for name, passes in [('max-passes',64), ('short-pass',63)]:
        add(name,lift,(697,303,128,64),(128,64),128,passes,383)
    (root/'grid.json').write_text(json.dumps(rows,indent=2)+'\n',encoding='utf-8')


def build(output, browser):
    with tempfile.TemporaryDirectory() as work:
        source, root = Path(work)/'source', Path(work)/'kit'
        source.mkdir()
        root.mkdir()
        subprocess.run(['node', '--input-type=module', '-e',
                        "import {fixtures} from './sdk/portable-check.mjs';fixtures(process.argv[1])",
                        source], check=True)
        corpus(root, source)
        subprocess.run(['node', 'sdk/check-take.mjs', '--export', root], check=True)
        cameras(root)
        compact(root)
        print('cameras', check(root, ['sdk/native/out/mole', '{painting}', '--request', '{request}'],
                               compare='cameras'))
        subprocess.run(['node', 'sdk/corpus/regions.mjs', root], check=True)
        for file in ('README.md', 'check.py', 'check-regions.py', 'check-grid.py', 'check-timed.py', 'LICENSE'):
            path = Path(file) if file == 'LICENSE' else Path('sdk/corpus')/file
            (root/file).write_bytes(path.read_bytes())
        subprocess.run([sys.executable, "-B", root/"check-grid.py", "sdk/native/out/mole"], check=True)
        for reader in (['sdk/native/out/mole'], [sys.executable, '-B', 'sdk/independent/regions.py']):
            subprocess.run([sys.executable, '-B', root/'check-regions.py', *reader], check=True)
        timed = 'sdk/media/TK01.md'
        docs = {
            'TIMED': (spec(timed, '## TK01 wire layout', 'The native API in request.h') +
                      '\n## TD01 wire layout\n\n' +
                      spec(timed, 'All fields are little endian. TD01', 'The synthetic 60 Hz') +
                      '\n' + spec(timed, '### TC01 wire layout', '## TK01 wire layout')),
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
