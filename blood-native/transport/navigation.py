"""Price scripted tours and unannounced seeks from cold on the same pack."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

from costs import HERE, itinerary
from lfd import inflate, require, transform
from pages import publish_pages
from revision import digest, read


def routes():
    # Held out from the crest and bank work. The locations and samples are
    # inputs to the benchmark and never used to place the page boundaries.
    return {
        'walk': [dict(sample=t,rect=[48+i*3,84,64,64])
                 for i,t in enumerate(range(592,624))],
        'reverse': [dict(sample=t,rect=[190,72,48,72],visible=t!=838)
                    for t in [802,806,810,814,818,822,826,830,834,838,842,846,
                              842,838,834,830,826,822,818,814,810,806,802]],
        'jump': [dict(sample=t,rect=[72,95,96,64]) for t in
                 [924,277,821,1530,2873,924,2500,277,1530,8129,924,2500,821,277,
                  6292,6300,8129,924,6281,6292,1530,924,277,821]]
    }


def choose(paths,cache,policy='free',extra=0):
    """Choose one layout offline, charging each complete cold visit once."""
    require(policy in ('free','guided') and type(extra) is int and extra>=0,'Invalid pricing')
    scores={}
    for path in paths.values():
        for pair in path['pairs']:
            if pair['cacheBytes']!=cache or 'minimum' in pair:
                continue
            row=scores.setdefault(pair['step'],dict(visits=0,bytes=0,requests=0))
            row['visits']+=1
            row['bytes']+=pair[policy]['bytes']
            row['requests']+=pair[policy]['requests']
    eligible=[dict(**row,step=step,estimatedBytes=row['bytes']+extra*row['requests'],
                   policy=policy,extra=extra,cacheBytes=cache)
              for step,row in scores.items() if row['visits']==len(paths)]
    require(eligible,'No layout completes every route')
    return min(eligible,key=lambda r:(r['estimatedBytes'],r['requests'],r['step']))


def compare(pack,steps,budgets,flow,output=None,export=None,cache=1400000,policy='free',extra=0):
    target=read(pack)
    raw=inflate(target)
    transform(raw,decode=raw[:4]==b'LFD1')
    require(raw[24:28]==bytes(4),'Expected an event-free painting')
    with tempfile.TemporaryDirectory() as work:
        root=Path(work)
        source=root/'target.gz'
        source.write_bytes(target)
        pages=[(s,publish_pages(source,root/str(s),s)) for s in steps]
        result=dict(sha256=digest(target).hex(),full=len(target),flow=flow,paths={})
        for name,stops in routes().items():
            route=itinerary(stops,raw)
            rows=[]
            for guided in [False,True]:
                plan=dict(pages=pages,budgets=budgets,window=1,seeks=[],route=route,flow=flow,lookahead=guided)
                (root/'plan.json').write_text(json.dumps(plan))
                report=json.loads(subprocess.check_output(['node',HERE/'cost-reader.mjs',root],timeout=300))
                if output:
                    file=output/(name+('-guided' if guided else '-free')+'.json')
                    file.write_text(json.dumps(dict(sha256=result['sha256'],pages=report)))
                rows.append(report)
            pairs=[]
            for free,guided in zip(*rows,strict=True):
                require(free['step']==guided['step'],'Mismatched groups')
                for a,b in zip(free['routes'],guided['routes'],strict=True):
                    require(not a.get('lookahead') and b['lookahead'],'Wrong policy')
                    for key in ['cacheBytes','minimum','stoppedAt','stage']:
                        require(a.get(key)==b.get(key),'Inconsistent route eligibility')
                    for left,right in zip(a['stops'],b['stops'],strict=True):
                        for key in ['sample','rect','visible','phases','upload','sourceWrites','drawSpans']:
                            require(left[key]==right[key],'Different camera playback')
                    entry=dict(step=free['step'],cacheBytes=a['cacheBytes'])
                    if 'minimum' in a:
                        entry.update(minimum=a['minimum'],stoppedAt=a['stoppedAt'])
                    else:
                        require(len(a['stops'])==len(route),'Incomplete playback')
                        for row,label in [(a,'free'),(b,'guided')]:
                            entry[label]=dict(**row['totals'],peak=row['peak'])
                    pairs.append(entry)
            result['paths'][name]=dict(stops=len(stops),visible=sum(s['visible'] for s in route),pairs=pairs)
        selection=choose(result['paths'],cache,policy,extra)
        result['selection']=selection
        if export:
            # Export the measured bytes directly. Keep the caller's pack immutable.
            import shutil
            shutil.copytree(root/str(selection['step']),export)
            selection['manifest']=dict(pages)[selection['step']]
        return result


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pack',type=Path)
    parser.add_argument('--reports',type=Path,help='New folder for per-stop presentation checks')
    parser.add_argument('--export-pages',type=Path,help='New local folder for the selected static layout')
    parser.add_argument('--cache',type=int,choices=[1400000,3200000],default=1400000)
    parser.add_argument('--policy',choices=['free','guided'],default='free')
    parser.add_argument('--extra',type=int,default=0,help='Estimated overhead in bytes per request')
    args=parser.parse_args()
    if args.reports:
        args.reports.mkdir()
    print(json.dumps(compare(args.pack,[1,4,12],[1400000,3200000],[929,84],args.reports,
                             args.export_pages,args.cache,args.policy,args.extra),indent=2))
