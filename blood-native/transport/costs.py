"""Price a painting for one visit, repeated seeks, a revision and a complete copy."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

from lfd import inflate, require, transform
from pages import publish_pages
from revision import digest, make, read, restore

HERE = Path(__file__).resolve().parent
LIMIT = 2**64 - 1


def itinerary(route, raw):
    require(type(route) is list and 1 <= len(route) <= 128, 'Expected 1 to 128 stops')
    w, h = memoryview(raw).cast('I')[1:3]
    result = []
    for stop in route:
        require(type(stop) is dict and stop.keys() <= {'rect','sample','visible'}, 'Invalid stop')
        t = stop.get('sample')
        if type(t) is str:
            require(1 <= len(t) <= 20 and t.isascii() and t.isdigit() and str(int(t)) == t,
                    'Expected decimal sample')
            t = int(t)
        require(type(t) is int and 0 <= t <= LIMIT, 'Invalid sample')
        visible = stop.get('visible', True)
        require(type(visible) is bool, 'Invalid visibility')
        rect = stop.get('rect', [0,0,w,h])
        require(type(rect) is list and len(rect) == 4 and all(type(n) is int for n in rect),
                'Invalid crop')
        x,y,a,b = rect
        require(0 <= x < x+a <= w and 0 <= y < y+b <= h, 'Crop outside painting')
        result.append(dict(sample=str(t),rect=rect,visible=visible))
    return result


def measure(path, base=None, steps=(4, 12, 24, 48), window=12, seeks=None, budgets=(), route=None, lookahead=False, flow=None):
    target = read(path)
    raw = inflate(target)
    transform(raw, decode=raw[:4] == b'LFD1')
    hz = int.from_bytes(raw[12:16], 'little')
    if seeks is None:
        seeks = [hz * 60, hz * 86400 * 45, 0]
    require(type(window) is int and 1 <= window <= 4096 and len(seeks) <= 64 and
            all(type(t) is int and 0 <= t <= LIMIT - window + 1 for t in seeks), 'Invalid seek window')
    require(1 <= len(steps) <= 32 and len(set(steps)) == len(steps)
            and all(type(step) is int and 1 <= step <= 384 for step in steps), 'Invalid group sizes')
    require(len(budgets) <= 8 and len(set(budgets)) == len(budgets) and
            all(type(n) is int and 0 < n <= 32 << 20 for n in budgets), 'Invalid cache budgets')
    require(type(lookahead) is bool and (not lookahead or route is not None), 'Lookahead needs a route')
    if route is not None:
        route = itinerary(route, raw)
    if flow is not None:
        require(route and isinstance(flow,(list,tuple)) and len(flow)==2 and
                all(type(n) is int for n in flow) and 0<=flow[0]<2**32 and 0<=flow[1]<=100
                and all((int(s['sample'])*1000+hz-1)//hz<2**53 for s in route)
                and raw[24:28]==bytes(4), 'Expected event-free route, u32 seed, 0..100 strength and safe milliseconds')
    if base:
        old = read(base)
        prior = inflate(old)
        transform(prior, decode=prior[:4] == b'LFD1')
        require(not route or prior[4:16] == raw[4:16], 'Route requires matching dimensions and rate')
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        source = root / 'target.gz'
        source.write_bytes(target)
        pages = [(s,publish_pages(source,root/str(s),s)) for s in steps]
        plan = dict(pages=pages,budgets=budgets, window=window, seeks=list(map(str,seeks)))
        if flow:
            require(not base or prior[24:28]==bytes(4), 'Expected event-free base')
            plan['flow']=flow
        if route:
            plan.update(route=route,baseline=bool(base),lookahead=lookahead)
            if base:
                (root/'base.gz').write_bytes(old)
        (root/'plan.json').write_text(json.dumps(plan))
        rows = json.loads(subprocess.check_output(
            ['node', HERE/'cost-reader.mjs', root], timeout=300))
        for row in rows:
            folder = root/str(row['step'])
            require(row['complete'] == sum(f.stat().st_size for f in folder.iterdir()),
                    'Receipt does not cover all groups')
    result = dict(sha256=digest(target).hex(), full=len(target), hz=hz,
                  decoded=len(raw), window=window, pages=rows)
    if base:
        update = dict(base=digest(old).hex(), bytes=len(target), via='full')
        if old == target:
            update.update(bytes=0,via='cached')
        else:
            try:
                patch = make(old,target)
            except ValueError as exc:
                update.update(reason=str(exc))
            else:
                require(restore(old,patch,digest(patch)) == target, 'Wrong revision')
                update.update(patch=len(patch))
                if len(patch) < len(target):
                    update.update(bytes=len(patch),via='patch')
        result['update'] = update
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('painting', type=Path)
    parser.add_argument('--base', type=Path)
    parser.add_argument('--step', type=int, action='append')
    parser.add_argument('--window',type=int,default=12)
    parser.add_argument('--seek',type=int,action='append')
    parser.add_argument('--cache-bytes', type=int, action='append', default=[])
    parser.add_argument('--recovery', type=Path)
    parser.add_argument('--flow',type=int,nargs=2,metavar=('SEED','STRENGTH'),help='Drive camera stops with the Blood current clock')
    parser.add_argument('--lookahead',action='store_true',help='Use visible route stops to guide eviction')
    parser.add_argument('--route', type=Path, help='JSON stops with sample, optional rect and visible')
    parser.add_argument('--html', type=Path)
    args=parser.parse_args()
    data = measure(args.painting,args.base,args.step or (4,12,24,48),args.window,args.seek,args.cache_bytes,
                   json.loads(args.route.read_text()) if args.route else None,args.lookahead,args.flow)
    if args.recovery:
        require(args.recovery.is_file(), 'Expected one recovery file')
        data['recovery'] = dict(bytes=args.recovery.stat().st_size)
    if args.html:
        with args.html.open('x') as out:
            out.write((HERE/'costs.html').read_text().replace('/*DATA*/',json.dumps(data).replace('<',r'\u003c')))
    print(json.dumps(data,indent=2))
