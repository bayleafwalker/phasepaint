"""Follow a resident Phasepaint reader's deadlines without a polling timer."""
from contextlib import contextmanager
from pathlib import Path
from subprocess import Popen, PIPE
import argparse
import time
import zlib

from delta import apply


@contextmanager
def open_take(command, scene, take, max_pixels=3440*1440):
    """Yield seek(us). The returned pixel array is borrowed until the next seek."""
    frame = shape = None
    with Popen([*command, scene, '--take-stream', take, str(max_pixels)],
               stdin=PIPE, stdout=PIPE) as reader:
        def seek(us):
            nonlocal frame, shape
            reader.stdin.write(us.to_bytes(8, 'little'))
            reader.stdin.flush()
            line = reader.stdout.readline(4096)
            if not line.endswith(b'\n'):
                raise ValueError('missing or incomplete take header')
            fields = line.decode('ascii').split()
            w, h, size, wake = map(int, fields[:4])
            if not (w > 0 and h > 0 and w*h <= max_pixels and 0 <= size <= 4*w*h
                    and (wake == 0 or us < wake < 2**64)):
                raise ValueError('invalid take reply')
            payload = reader.stdout.read(size)
            if len(payload) != size:
                raise ValueError('truncated take payload')
            frame = apply(frame if shape == (w, h) else None, w, h, payload)
            shape = w, h
            return shape, frame, fields[4:], wake or None, len(line)+size

        yield seek
        reader.stdin.close()
        if reader.wait():
            raise ValueError('take reader failed')


def follow(seek, start, end, realtime=False):
    """Render [start,end) in microseconds. A late host skips directly to now."""
    epoch = time.monotonic_ns()
    at = start
    while at < end:
        shape, frame, events, wake, size = seek(at)
        yield at, shape, frame, events, wake, size
        if wake is None or wake >= end:
            return
        at = wake
        if realtime:
            due = epoch + (wake-start)*1000
            while (remaining := due-time.monotonic_ns()) > 0:
                time.sleep(min(remaining/1e9, 3600))
            at = max(wake, start+(time.monotonic_ns()-epoch)//1000)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reader', type=Path)
    parser.add_argument('painting', type=Path)
    parser.add_argument('take', type=Path)
    parser.add_argument('end_us', type=int)
    parser.add_argument('--start-us', type=int, default=0)
    parser.add_argument('--realtime', action='store_true')
    args = parser.parse_args()
    if not 0 <= args.start_us < args.end_us <= 2**64:
        parser.error('expected a nonempty interval of u64 timestamps')
    with open_take([args.reader.resolve()], args.painting, args.take) as seek:
        for at, shape, frame, events, wake, size in follow(seek, args.start_us, args.end_us, args.realtime):
            print(at, *shape, zlib.crc32(frame), wake or 0, size, *events, flush=True)
