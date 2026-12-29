"""Measure standalone renderers serially. Uses Linux wait4 child resource use."""
import json
import os
import statistics
import subprocess
import sys
import tempfile
import time

def sample(binary, args):
    with tempfile.TemporaryFile() as log:
        begin = time.monotonic()
        child = subprocess.Popen([binary, *args], stdout=subprocess.DEVNULL, stderr=log)
        _, status, usage = os.wait4(child.pid, 0)
        child.returncode = os.waitstatus_to_exitcode(status)
        wall = time.monotonic() - begin
        log.seek(0)
        lines = log.read().decode().splitlines()
        if child.returncode:
            raise RuntimeError(lines[-4:])
    result = dict(wall=round(wall, 3), cpu=round(usage.ru_utime + usage.ru_stime, 3),
                  peakMiB=round(usage.ru_maxrss / 1024, 1))
    for line in lines:
        if line.startswith('present_intervals '):
            _,count,_,ns=line.split()
            result['presentCallsPerSec']=round(1e9*int(count)/int(ns),2)
        if line.startswith('last_tick '):
            _,tick,_,skipped,_,repeated=line.split()
            result.update(lastTick=int(tick), skippedSamples=int(skipped), repeatedSamples=int(repeated))
    if args[0] == '--bench':
        times = [int(x[5:])/1e6 for x in lines if x.startswith('draw ')]
        if len(times) != 384 or min(times) <= 0 or not lines[0].startswith('load '):
            raise ValueError('incomplete loop')
        times.sort()
        result.update(loadMs=round(int(lines[0][5:])/1e6, 2),
                      medianMs=round(statistics.median(times), 3),
                      meanMs=round(statistics.mean(times), 3),
                      p95Ms=round(times[364], 3),
                      over144=sum(t>1000/144 for t in times))
    return result

if __name__ == '__main__':
    if len(sys.argv)<2:
        sys.exit('load.py LABEL=EXECUTABLE ...')
    builds = [item.split('=', 1) for item in sys.argv[1:]]
    for scene in os.environ.get('SCENES','demo').split():
        for label, binary in builds:
            print(json.dumps(dict(scene=scene, build=label, **sample(binary,['--bench',scene]))),flush=True)
        builds.reverse()
