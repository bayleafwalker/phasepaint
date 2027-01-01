"""Run an external decoder against timed views. No Phasepaint dependency."""
import json
from pathlib import Path
import subprocess
import sys


def check(root, command):
    cases = json.loads((root / 'timed.json').read_text(encoding='utf-8'))
    expected = []
    for fmt in ('LFB1', 'LFD1', 'PN01', 'QFP1', 'QFP2'):
        for tag, rejected in [('TK01', 11), ('TD01', 12), ('TC01', 16)]:
            if fmt.startswith('QFP') and tag != 'TK01':
                continue
            prefix = fmt + '-' + tag
            for i in range(11):
                expected.append((fmt+'.pp', prefix+'.tk', prefix+'-'+str(i)+'.rgba', False))
            for i in range(rejected):
                expected.append((fmt+'.pp', prefix+'-reject-'+str(i)+'.tk', None, True))
    if [(r['painting'], r['take'], r.get('pixels'), r.get('reject', False)) for r in cases] != expected:
        raise ValueError('incomplete or reordered timed cases')
    valid = invalid = 0
    for row in cases:
        args = [str(root / row['painting']), str(root / row['take']), row['us']]
        if '{painting}' in command:
            values = dict(zip(('{painting}', '{take}', '{us}'), args))
            invocation = [values.get(arg, arg) for arg in command]
        else:
            invocation = [*command, *args]
        result = subprocess.run(invocation, capture_output=True, timeout=30)
        if row.get('reject'):
            if result.returncode != 2 or result.stdout:
                raise ValueError('invalid take accepted or wrong error status: ' + row['take'])
            invalid += 1
        else:
            if result.returncode or result.stdout != (root / row['pixels']).read_bytes():
                raise ValueError('incorrect frame: ' + row['pixels'])
            if result.stderr != ''.join(name+'\n' for name in row['events']).encode('ascii'):
                raise ValueError('incorrect events: ' + row['pixels'])
            valid += 1
    if (valid, invalid) != (121, 139):
        raise ValueError('incomplete timed corpus')
    return valid, invalid


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit('usage: python3 check-timed.py READER [OPTIONS...]')
    print('timed', check(Path(__file__).resolve().parent, sys.argv[1:]))
