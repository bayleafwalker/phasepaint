"""Drive a resident reader one request at a time against the extracted kit."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys


def packet(record):
    return len(record).to_bytes(4, 'little') + record


def replay(root, command):
    groups = {}
    for manifest in ('cases.json', 'cameras.json'):
        for row in json.loads((root / manifest).read_text()):
            if 'reject' not in row:
                groups.setdefault(row['painting'], []).append(row)
    count = 0
    for painting, rows in groups.items():
        limit = max(r['width'] * r['height'] for r in rows)
        args = [*command, root / painting, '--stream', str(limit)]
        with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as reader:
            for row in rows + rows[:1]:
                data = packet((root / row['request']).read_bytes())
                reader.stdin.write(data[:2])
                reader.stdin.flush()
                reader.stdin.write(data[2:])
                reader.stdin.flush()
                w, h = row['width'], row['height']
                header = ' '.join([str(w), str(h), *row.get('events', [])]) + '\n'
                if reader.stdout.readline(4096) != header.encode():
                    raise ValueError(f"{row['request']}: dimensions or events differ")
                pixels = reader.stdout.read(w*h*4)
                if 'pixels' in row:
                    match = pixels == (root / row['pixels']).read_bytes()
                else:
                    match = hashlib.sha256(pixels).hexdigest() == row['rgba256']
                if not match:
                    raise ValueError(f"{row['request']}: stream pixels differ")
                count += 1
            reader.stdin.close()
            if reader.wait(timeout=10) or reader.stdout.read():
                raise ValueError(f'{painting}: unexpected stream termination')
    if count != 169 or len(groups) != 8:
        raise ValueError('incomplete stream corpus')
    first = groups['LFB1.pp'][0]
    data = packet((root / first['request']).read_bytes())
    wrong = packet((root / groups['PN01.pp'][0]['request']).read_bytes())
    args = [*command, root / 'LFB1.pp', '--stream']
    limit = first['width'] * first['height']
    valid = subprocess.run([*args, str(limit)], input=data, capture_output=True,
                           timeout=10, check=True).stdout
    for cap, payload, expected in [
            (0, b'', b''), (4953601, b'', b''), (limit-1, data, b''),
            (limit, wrong, b''), (limit, data[:3], b''), (limit, data[:-1], b''),
            (limit, b'\xff'*4, b''), (limit, bytes(4), b''),
            (limit, data + wrong, valid), (limit, data + data[:1], valid)]:
        result = subprocess.run([*args, str(cap)], input=payload, capture_output=True, timeout=10)
        if result.returncode != 2 or result.stdout != expected:
            raise ValueError(f'bad stream rejection at {cap} pixels, {len(payload)} bytes')
    print(f'{count} resident replies and 10 stream failures matched')


if __name__ == '__main__':
    replay(Path(sys.argv[1]), sys.argv[2:])
