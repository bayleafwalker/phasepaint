"""Run a trusted local PI01 reader against the offline regional witnesses."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check(root, command):
    doc = json.loads((root/'regions.json').read_bytes())
    data = (root/'regional.pi').read_bytes()
    if digest(data) != doc['input256']:
        raise ValueError('damaged regional input')
    if [row['name'] for row in doc['cases']] != ['water','held','late','corner','overview']:
        raise ValueError('missing or reordered regional case')

    with tempfile.TemporaryDirectory() as work:
        source = Path(work)/'input.pi'
        for case in doc['cases']:
            name = case['name']
            record = root/(name+'.pr')
            if digest(record.read_bytes()) != case['request256']:
                raise ValueError('damaged regional request')
            reads = sorted(case['reads'])
            total = sum(size for _, size in reads)
            source.write_bytes(data)

            def run(label, expected=None, limit=total, request=None, status=3):
                args = [*command, '--region', source, *map(str, case['crop']), '--max-read', str(limit)]
                if request:
                    args.extend(['--request', request])
                result = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True, timeout=30)
                if expected is None:
                    ok = result.returncode == status and not result.stdout
                else:
                    ok = result.returncode == 0 and digest(result.stdout) == expected
                if not ok:
                    raise ValueError(f'{name} {label} failed, exit {result.returncode} {result.stderr[:160]!r}')

            run('cut', case['cut256'])
            run('pixels', case['rgba256'], request=record)
            run('budget', limit=total-1)
            if name == 'water':
                run('unrelated request', request=root/'corner.pr', status=2)
                gap = next(a+n for (a,n),(b,_) in zip(reads, reads[1:]) if b > a+n)
                for at, label, expected in [(gap, 'outside', case['cut256']),
                                            (reads[2][0], 'dependency', None)]:
                    damaged = bytearray(data)
                    damaged[at] ^= 1
                    source.write_bytes(damaged)
                    run(label, expected)
    print('5 regional cuts, 5 frames, 5 short budgets, 1 wrong request, 2 damaged inputs passed')


if __name__ == '__main__':
    if not sys.argv[1:]:
        sys.exit('usage: python3 check-regions.py PATH_TO_READER [ARGS...]')
    try:
        check(Path(__file__).resolve().parent, sys.argv[1:])
    except ValueError as exc:
        sys.exit(str(exc))
