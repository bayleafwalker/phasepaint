"""Standalone playback bounds and grid selection. See ../media/PLAYBACK.md."""
import argparse
import json
import sys

import indexed
import lfb1
import panorama
import request
from lfb1 import require, uint


def scene_counts(p):
    if isinstance(p, indexed.Indexed):
        return p.work.copy()
    spans = visits = 0
    writes, edges = p.width*p.height, 2*len(p.events)
    for layer in p.layers:
        offsets = layer.offsets
        longest = largest = 0
        for start, end in zip(offsets, offsets[1:]):
            pairs = lfb1.PAIR.iter_unpack(p._data[4*start:4*end])
            longest = max(longest, (end-start)//2)
            largest = max(largest, sum(b-a for a, b in pairs))
        spans += longest
        writes += largest
        if len(offsets) > 2:
            edges += len(offsets)-1
            visits += offsets[-1]-offsets[0]
    return dict(maxSpans=spans, maxSourceWrites=writes, maxWakeEdges=edges, maxWakeSpans=visits)


def panorama_counts(p, q, size, playback):
    x, y, w, h = q.crop
    cols, rows = size
    holds = dict(q.holds)
    writes, edges = cols*rows, 0

    def before(row):
        # Count centres strictly below an integer threshold in source space.
        return min(rows, max(0, (2*(row-y)*rows+h-1)//(2*h)))

    passes = [(p.before, False), (p.after, False)]
    if p.mirror:
        line, _, amplitude, _ = p.mirror
        passes.append((p.before, True))
    for groups, reflected in passes:
        reach = 2*amplitude if reflected else 0
        for clock, offset, path, shapes in groups:
            dx, dy = path[::2], path[1::2]
            if clock == -1:
                dx, dy = dx[:1], dy[:1]
            else:
                name, period = p.clocks[clock], p.periods[clock]
                if not playback or name in holds or period == 1:
                    n, d = holds.get(name, (q.sample % period, period))
                    tick = (n*period//d + offset) % period
                    i, f = divmod(tick*len(dx), period)
                    def position(axis):
                        return [axis[i]+(axis[(i+1) % len(axis)]-axis[i])*f//period]
                    dx, dy = position(dx), position(dy)
            l, r, a, b = min(dx), max(dx), min(dy), max(dy)
            for _, kind, *coords in shapes:
                xs, ys = coords[::2], coords[1::2]
                left, right = min(xs), max(xs)
                if right+r <= x-reach or left+l >= x+w+reach:
                    continue
                top, bottom = min(ys), max(ys)
                lo, hi = top+a, bottom+b
                if reflected:
                    # Invert the half-open interval under row -> 2*line-1-row.
                    lo, hi = max(line, 2*line-hi), 2*line-lo
                count = min(max(0, before(hi)-before(lo)), ((bottom-top)*rows+h-1)//h)
                writes += count*min(cols, ((right-left)*cols+w-1)//w)
                edges += count*(len(xs) if kind == 2 else 1)
    return dict(writes=writes, edges=edges)


def choose(edition, record, playback, resize, limits):
    q = edition.restore(record)
    p = edition.program
    spatial = isinstance(p, panorama.Panorama)
    fixed = {} if spatial else scene_counts(p)
    caps = dict(writes=320000000, edges=12000000) if spatial else {}
    limits = limits.copy()
    compact = 'maxGridPixels' in limits or 'maxGridStrips' in limits
    cells = limits.pop('maxGridPixels', 0)
    passes = limits.pop('maxGridStrips', 1)
    if compact:
        require(isinstance(p, indexed.Indexed) and uint(cells, 32) and 1 <= cells <= 131072
                and uint(passes, 32) and 1 <= passes <= 64, "invalid indexed grid policy")
        fixed['maxSpans'] *= passes
    for key, value in limits.items():
        require((key == 'outputBytes' or key in fixed or key in caps) and uint(value, 64),
                "invalid work limit")
        caps[key] = min(caps.get(key, value), value)
    scales = [(1, 1)]
    if resize:
        scales += [(k, 16) for k in range(15, 0, -1)] + [(1, 2**k) for k in range(5, 13)]
    previous = None
    for n, d in scales:
        size = tuple(max(1, (2*n*axis+d)//(2*d)) for axis in q.size)
        if previous == size:
            continue
        previous = size
        area = 4*size[0]*size[1]
        if area > caps.get('outputBytes', area):
            continue
        if compact:
            cols, rows = (min(a, b) for a, b in zip(q.crop[2:], size))
            lines = cells // cols
            if lines * passes < rows:
                continue
            if passes > 1:
                fixed['gridStrips'] = (rows+lines-1)//lines
        counts = panorama_counts(p, q, size, playback) if spatial else fixed
        result = dict(counts, outputBytes=area, scope=('playback' if playback else 'request') if spatial else 'scene')
        if all(result[key] <= value for key, value in caps.items()):
            return result, size
    raise ValueError("work budget exceeded")


def work(edition, record, *, playback=True, **policy):
    require(set(policy) <= {'maxGridPixels', 'maxGridStrips'}, "limits require --fit")
    return choose(edition, record, playback, False, policy)[0]


def fit(edition, record, **limits):
    _, size = choose(edition, record, True, True, limits)
    q = edition.restore(record)
    return edition.save(q.sample, crop=q.crop, size=size, holds=dict(q.holds))


def binding(edition):
    p = edition.program
    require(isinstance(p, lfb1.Program), "expected a layered edition")
    return edition.title, edition.clocks, p.width, p.height, p.rate


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("edition")
    parser.add_argument("request")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--frame", action="store_true")
    mode.add_argument("--fit", action="store_true")
    parser.add_argument("--from-base")
    options = {"grid-pixels":"maxGridPixels", "grid-strips":"maxGridStrips",
               "output-bytes":"outputBytes", "writes":"writes", "edges":"edges",
               "spans":"maxSpans", "source-writes":"maxSourceWrites",
               "wake-edges":"maxWakeEdges", "wake-spans":"maxWakeSpans"}
    for option, name in options.items():
        parser.add_argument("--"+option, dest=name, type=int)
    args = parser.parse_args()
    try:
        edition = request.decode(request.read(args.from_base if args.from_base is not None
                                              else args.edition, request.WIRE))
    except ValueError as exc:
        parser.exit(3, str(exc)+"\n")
    try:
        record = request.read(args.request, request.MAX_REQUEST)
        if args.from_base is not None:
            require(args.fit, "transfer requires --fit")
            signature = binding(edition)
            q = edition.restore(record)
            del edition
            try:
                edition = request.decode(request.read(args.edition, request.WIRE))
            except ValueError as exc:
                parser.exit(3, str(exc)+"\n")
            require(binding(edition) == signature, "incompatible detail")
            record = edition.save(q.sample, crop=q.crop, size=q.size, holds=dict(q.holds))
        limits = {k:vars(args)[k] for k in options.values() if vars(args)[k] is not None}
        if args.fit:
            sys.stdout.buffer.write(fit(edition, record, **limits))
        else:
            print(json.dumps(work(edition, record, playback=not args.frame, **limits)))
    except ValueError as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    try:
        main()
    except OSError as exc:
        sys.exit(str(exc))
