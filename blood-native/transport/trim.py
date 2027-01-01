"""Drop or reshape paint that no host can ever show. TRIM.md has the definition."""

import argparse
import struct
import zlib
from pathlib import Path

from lfd import PITCH, WIRE, inflate, put, smallest, transform

FIXED = 64
BUDGET = 64_000_000


def parse(raw):
    """Split a valid LFB1 body into its leading words and (ink, clock, poses) layers."""
    transform(raw)  # Raises on an invalid program.
    words = memoryview(raw).cast("I").tolist()
    _, _, _, _, clocks, count, events, _ = words[:8]
    at = head = 8 + 3 * clocks + 54 * events
    layers = []
    for _ in range(count):
        ink, clock, poses = words[at : at + 3]
        ends = words[at + 3 : at + 4 + poses]
        layers.append(
            (
                ink,
                clock,
                [
                    list(zip(words[a:b:2], words[a + 1 : b : 2], strict=True))
                    for a, b in zip(ends, ends[1:])
                ],
            )
        )
        at = ends[-1]
    return words[:head], layers


def turns(layers, clock):
    """The poses each layer on a clock shows together, once per class of turns."""
    members = [i for i, layer in enumerate(layers) if layer[1] == clock]
    counts = [len(layers[i][2]) for i in members]
    slots = {tuple(j * p // q for p in counts) for q in set(counts) for j in range(q)}
    return [dict(zip(members, row, strict=True)) for row in sorted(slots)]


def cells(a, b):
    """One run as a bitmask of its row."""
    return ((1 << (b - a)) - 1) << a % PITCH


def by_row(runs):
    """Row number to its runs and their bitmask."""
    rows = {}
    for a, b in runs:
        row, mask = rows.get(a // PITCH, ([], 0))
        rows[a // PITCH] = [*row, (a, b)], mask | cells(a, b)
    return rows


def join(runs, hidden):
    """Drop hidden runs, then close hidden gaps between the others."""
    out = []
    for a, b in runs:
        y = a // PITCH
        if not cells(a, b) & ~hidden[y]:
            continue
        if out and out[-1][0] // PITCH == y and not cells(out[-1][1], a) & ~hidden[y]:
            a = out.pop()[0]
        out.append((a, b))
    return out


def repeat(poses, hidden):
    """Repeat a row of the previous pose where only hidden cells differ."""
    out = []
    before = {}
    for rows, covered in zip(poses, hidden, strict=True):
        now = {}
        for y, (row, mask) in rows.items():
            if mask & ~covered[y]:
                old = before.get(y, ([], 0))
                same = not (old[1] ^ mask) & ~covered[y] and len(old[0]) <= len(row)
                now[y] = old if same else (row, mask)
        out.append([run for row, _ in now.values() for run in row])
        before = now
    return out


def spans(poses, width):
    """The bytes LFD1 stores for one layer's runs."""
    coded = bytearray()
    for runs in poses:
        end = 0
        for a, b in runs:
            y, x = divmod(a, PITCH)
            put(coded, y * width + x - end + 1)
            put(coded, b - a)
            end = y * width + x + b - a
    return coded


def trim(raw):
    """Return an LFB1 body that shows the same picture with less stored paint."""
    words, layers = parse(raw)
    width, height = words[1:3]
    classes = {k: turns(layers, k) for k in range(words[4])}
    # Row masks of what later layers cover: always, and per clock and class.
    fixed = [0] * height
    covers = {k: [[0] * height for _ in v] for k, v in classes.items()}
    chosen = []
    for index in reversed(range(len(layers))):
        _, clock, poses = layers[index]
        rows = [by_row(runs) for runs in poses]
        if clock == FIXED:
            hidden = [fixed[:]]
            for y, (_, mask) in rows[0].items():
                fixed[y] |= mask
        else:
            hidden = [[-1] * height for _ in poses]
            for pick, cover in zip(classes[clock], covers[clock], strict=True):
                pose = hidden[pick[index]]
                for y in range(height):
                    pose[y] &= cover[y] | fixed[y]
            for pick, cover in zip(classes[clock], covers[clock], strict=True):
                for y, (_, mask) in rows[pick[index]].items():
                    cover[y] |= mask
        joined = [join(*pair) for pair in zip(poses, hidden, strict=True)]
        chosen.append(
            min(
                (poses, joined, repeat(rows, hidden)),
                key=lambda option: len(zlib.compress(spans(option, width), 6)),
            )
        )
    chosen.reverse()

    def painted(poses):
        return sum(b - a for runs in poses for a, b in runs)

    # Closing gaps adds cells. Undo it where the format would refuse them.
    total = sum(map(painted, chosen))
    for index, (_, _, poses) in enumerate(layers):
        gain = painted(chosen[index]) - painted(poses)
        if total > BUDGET and gain > 0:
            total -= gain
            chosen[index] = poses

    for (ink, clock, _), poses in zip(layers, chosen, strict=True):
        ends = [len(words) + 4 + len(poses)]
        for runs in poses:
            ends.append(ends[-1] + 2 * len(runs))
        words += [ink, clock, len(poses), *ends]
        words += [edge for runs in poses for run in runs for edge in run]
    return struct.pack(f"<{len(words)}I", *words)


def pack(blob):
    """Return the smallest gzip member found for one LFB1 or LFD1 program."""
    raw = inflate(blob)
    if raw[:4] == b"LFD1":
        raw = transform(raw, decode=True)
    best = smallest(blob, raw, transform(raw))
    trimmed = trim(raw)
    return smallest(best, trimmed, transform(trimmed))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    try:
        with args.input.open("rb") as src:
            blob = src.read(WIRE + 1)
        result = pack(blob)
        with args.output.open("xb") as out:
            out.write(result)
        print(f"{len(blob)} -> {len(result)} bytes")
    except (ValueError, OSError, zlib.error) as error:
        parser.error(str(error))
