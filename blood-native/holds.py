"""Independent integer sampling oracle for unbounded LFB desktop playback."""
import gzip
import os
import struct
import subprocess
from pathlib import Path


def unpack(pack):
    raw = gzip.decompress(Path(pack).read_bytes())
    return struct.unpack(f'<{len(raw)//4}I', raw)


def write(pack, data):
    Path(pack).write_bytes(gzip.compress(struct.pack(f'<{len(data)}I', *data), mtime=0))


def pose(data, time, events):
    at = 8
    clocks = []
    for _ in range(data[4]):
        d, step, offset = data[at:at+3]
        clocks.append(((step*time+offset) % d, d))
        at += 3
    result = []
    for _ in range(data[6]):
        clock, a, b, c, e = data[at:at+5]
        n, d = clocks[clock]
        if events:
            after, before = n*b >= a*d, n*e < c*d
            result.append(after and before if a*e < c*b else after or before)
        at += 54
    for _ in range(data[5]):
        clock, count = data[at+1:at+3]
        if clock != 64:
            n, d = clocks[clock]
            result.append(n*count//d)
        at = data[at+3+count]
    return result


def verify(path, ferry):
    pack = path / 'demo.qfp.gz'
    log = path / 'held.log'
    env = dict(os.environ, PP_PACK_DIR=str(path), PP_STATS='0', PP_EVENT_LOG='')

    def drive(hz, entries, journal=False):
        script = ''.join(f'{ns} {key} {visible}\n' for ns, key, visible in entries)
        out = subprocess.check_output([path / 'player', '--hz', str(hz)],
            env=dict(env, PP_EVENT_LOG=str(log) if journal else ''),
            input=script.encode(), timeout=30).decode().splitlines()
        return ([int(x.split()[1]) for x in out if x.startswith('draw ')],
                [int(x.split()[1]) for x in out if x.startswith('wait ')])

    data = unpack(ferry)
    write(pack, data)
    for logging in (False, True):
        # Poll every sample, even during holds, to exercise spurious wakes.
        poses = [pose(data, t, logging) for t in range(2305)]
        changes = [0]+[t for t in range(1,len(poses)) if poses[t] != poses[t-1]]
        shown, waits = drive(144, [((t*10**9+143)//144,0,1) for t in range(1,len(poses))], logging)
        if shown != changes:
            raise AssertionError(('sample sequence', shown[:10], changes[:10]))
        for t, end in zip(changes, changes[1:]):
            delta = (end*10**9+143)//144 - (t*10**9+143)//144
            if waits[t] != (delta+999999)//1000000:
                raise AssertionError(('deadline', t, end, waits[t]))
        print('Last Ferry', len(poses), 'samples,', len(shown), 'submissions, journal', logging)
    reference = path / 'held-reference.log'
    subprocess.run([path / 'player', '--deliver', 'demo', str(len(poses))],
                   env=dict(env, PP_EVENT_LOG=str(reference)), check=True)
    if not log.read_bytes() or log.read_bytes() != reference.read_bytes():
        raise AssertionError('journal changed during held playback')

    # Two alternating poses, each with a single span. The reverse clock
    # crosses zero on the very next sample, then holds for half a turn.
    simple = [0x3142464c,2,1,1000,1,1,0,0xff000000,1000,1,0,
              0xffffffff,0,2,17,19,21,0,1,1,2]
    write(pack, simple)
    actual = drive(1000, [(200000000,2,1),(900000000,2,1),(1200000000,0,1)])
    if actual != ([0,500],[500,-1,300,500]):
        raise AssertionError(('pause inside hold',actual))
    actual = drive(1000, [(100000000,6,1),(250000000,0,0),(750000000,6,1)])
    if actual != ([0,100,250],[500,400,-1,250]):
        raise AssertionError(('expose and restore',actual))
    for modulus, step, offset, wait in [(1000,999,0,1),(1000,999,499,500),
            (1000,0,12,-1),(4294967295,1,0,2147483647),(7,3,2,1000)]:
        simple[8:11] = modulus,step,offset
        write(pack, simple)
        actual = drive(1000 if modulus==1000 else 1, [])
        if actual != ([0],[wait]):
            raise AssertionError((modulus,step,offset,actual))
    print('pause, expose, restore, reverse, frozen and maximum modulus passed')

    # A static plate with only an event clock. No layer can force a wake.
    # The 7/8 -> 1/8 interval wraps. The first entry after a 3,072-sample
    # hold must survive even when it exceeds one journal drain batch.
    event = [0,7,8,1,8,1,ord('x')]+[0]*47
    still = [0x3142464c,1,1,1000,1,1,1,0xff000000,4096,1,0,*event,
             0xffffffff,64,1,70,72,0,1]
    write(pack, still)
    if drive(1000, []) != ([0],[-1]):
        raise AssertionError('unlogged events woke a static plate')
    for step, edges in [(1,[512,3584,4608,7680]),(4095,[513,3585,4609,7681])]:
        still[9] = step
        write(pack, still)
        log = path / f'edges-{step}.log'
        shown, waits = drive(1000, [(t*1000000,0,1) for t in edges], True)
        if shown != [0,*edges] or waits != [edges[0],3072,1024,3072,1024]:
            raise AssertionError(('event-only clock',step,shown,waits))
        entries = [int(x.split()[-1]) for x in log.read_text().splitlines()]
        if entries != [0,edges[1],edges[3]]:
            raise AssertionError(('missing entry',step,entries))
    still[8:11] = 4,1,0
    still[12:16] = 7,8,15,16
    write(pack, still)
    if drive(1000, [], True) != ([0],[-1]):
        raise AssertionError('unreachable interval woke the player')
    print('event-only wrap, reverse, long journal holds and unreachable windows passed')
