"""Summarize one feedback stream. Absolute workstation clock values stay local."""
import json
import math
import sys


def distribution(values):
    ordered = sorted(values)
    def ms(q):
        return round(ordered[math.ceil(q*len(ordered))-1]/1e6,4)
    return dict(p50=ms(.5),p95=ms(.95),maximum=ms(1))


def summarize(rows, output, warm=12):
    if type(warm) is not int or not isinstance(rows,list) or len(rows)<warm+2 or warm<0:
        raise ValueError('Short trace')
    last = -1
    if not output:
        raise ValueError('Missing output')
    for row in rows:
        if not isinstance(row,dict) or any(type(row.get(k)) is not int or row[k]<0 for k in
                ('ready','requested','start','drawn','sent','received')):
            raise ValueError('Missing or invalid timing')
        if type(row.get('discarded', False)) is not bool:
            raise ValueError('Expected boolean discard')
        if not (last < row['ready'] <= row['start'] <= row['drawn'] <= row['sent'] <= row['received']):
            raise ValueError('Invalid native timing')
        if row['requested'] < 0 or row['requested'] > row['start']-row['ready']:
            raise ValueError('Invalid native timing')
        last = row['sent']
        if row.get('discarded'):
            if 'shown' in row:
                raise ValueError('Discard cannot be presented')
            continue
        if any(type(row.get(k)) is not int or row[k]<0 or row[k]>=2**bits for k,bits in
               [('refresh',32),('flags',32),('sequence',64),('shown',64)]):
            raise ValueError('Invalid compositor data')
        if row.get('output')!=output:
            raise ValueError('Unexpected output')
        if row['shown'] < row['sent']:
            raise ValueError('Presentation predates submission')

    trials = rows[warm:]
    elapsed_ns = max(r['received'] for r in trials)-trials[0]['ready']
    visible = [r for r in trials if not r.get('discarded')]
    if len(visible)<2 or elapsed_ns<=0:
        raise ValueError('No usable presentation interval')
    def elapsed(a,b,subset=visible):
        return distribution([r[b]-r[a] for r in subset])
    intervals = [b['shown']-a['shown'] for a,b in zip(visible,visible[1:])]
    if min(intervals)<=0:
        raise ValueError('Non-monotonic feedback')
    return dict(output=output,warmup=warm,attempts=len(rows)-warm,presented=len(visible),
                discarded=len(rows)-warm-len(visible),flags=sorted({r['flags'] for r in visible}),
                refreshNs=sorted({r['refresh'] for r in visible}),
                deferred=sum(r['requested']>0 for r in trials),
                nonzeroSequences=sum(r['sequence']!=0 for r in visible),
                windowMs=round(elapsed_ns/1e6,3),windowPresentedPerSecond=round(len(visible)*1e9/elapsed_ns,2),
                requestedWaitMs=distribution([r['requested'] for r in trials]),
                actualWaitMs=elapsed('ready','start',trials),
                bloodPipeMs=elapsed('start','drawn',trials),hostMs=elapsed('drawn','sent',trials),
                readyToPresentationMs=elapsed('ready','shown'),
                compositorMs=elapsed('sent','shown'),phaseToPresentationMs=elapsed('start','shown'),
                intervalsMs=distribution(intervals),feedbackPerSecond=round(len(intervals)*1e9/sum(intervals),2))


if __name__=='__main__':
    print(json.dumps(summarize(json.load(sys.stdin),sys.argv[1]),indent=2))
