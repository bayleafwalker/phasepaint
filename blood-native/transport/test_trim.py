"""Acceptance for trim.py against TRIM.md. The standalone reader in sdk/independent is the judge."""

import gzip
import random
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(HERE), str(ROOT / "sdk/independent")]

import lfb1
from lfd import convert, inflate, transform
from trim import pack, trim

FIXED = 64
PITCH = 1720
LIVING = ROOT / "experiments/living"
# Largest accepted pack, in bytes, for works with much hidden paint.
PACKS = {
    LIVING / "lifeblood/programs/north-mole.qfp.gz": None,
    LIVING / "lifeblood/programs/reed-light.qfp.gz": None,
    LIVING / "ferry/last-ferry.qfp.gz": 4540,
    LIVING / "crossing/glasswater.qfp.gz": 8010,
    ROOT / "present/stage/post/last-collection.qfp.gz": 5210,
    ROOT / "present/stage/letter/letter-357.qfp.gz": 3700,
    ROOT / "experiments/applications/game/gate/demo.qfp.gz": 8520,
    ROOT / "present/stage/counter/which-letter.qfp.gz": 7750,
}


def build(width, height, clocks, layers):
    """layers: (clock, poses), each pose a list of (x, y, length)."""
    words = [0x3142464C, width, height, 12, len(clocks), len(layers), 0, 0xFF000000]
    for clock in clocks:
        words += clock
    for index, (clock, poses) in enumerate(layers):
        words += [0xFF000001 + index, clock, len(poses)]
        at = len(words) + len(poses) + 1
        offsets = [at]
        for pose in poses:
            at += 2 * len(pose)
            offsets.append(at)
        words += offsets
        for pose in poses:
            for x, y, length in pose:
                words += [y * PITCH + x, y * PITCH + x + length]
    return struct.pack(f"<{len(words)}I", *words)


def body(blob):
    raw = inflate(blob)
    return transform(raw, decode=True) if raw[:4] == b"LFD1" else raw


def views(program):
    """Each clock alone at every distinguishable turn, and the fixed layers alone."""
    count = len(program.clocks)
    everything = set(range(count))
    yield [(0, 1)] * count, everything
    for clock in range(count):
        sizes = {len(v.offsets) - 1 for v in program.layers if v.clock == clock}
        for n, d in {(j, size) for size in sizes for j in range(size)}:
            turns = [(0, 1)] * count
            turns[clock] = n, d
            yield turns, everything - {clock}


def differences(before, after):
    """Views whose topmost layer differs anywhere. Distinct inks turn a picture into an ownership map."""
    a, b = lfb1.decode(before), lfb1.decode(after)
    inks = [0xFF000000 + i for i in range(len(a.layers) + 1)]
    return sum(
        a.draw(phases=turns, hidden=hidden, palette=inks)
        != b.draw(phases=turns, hidden=hidden, palette=inks)
        for turns, hidden in views(a)
    )


def runs(raw):
    program = lfb1.decode(raw)
    return [
        [
            list(lfb1.PAIR.iter_unpack(program._data[4 * a : 4 * b]))
            for a, b in zip(layer.offsets, layer.offsets[1:])
        ]
        for layer in program.layers
    ]


def every_run(raw):
    for layer in runs(raw):
        for pose in layer:
            yield from pose


def covers(raw, layer, pose, x, y=0):
    return any(a <= y * PITCH + x < b for a, b in runs(raw)[layer][pose])


def random_program(rng):
    width, height = rng.randint(1, 14), rng.randint(1, 4)
    clocks = [
        (d, rng.randrange(d), rng.randrange(d))
        for d in (rng.randint(1, 30) for _ in range(rng.randint(0, 3)))
    ]
    layers = []
    for _ in range(rng.randint(1, 7)):
        clock = rng.choice([FIXED, *range(len(clocks))])
        poses = []
        for _ in range(1 if clock == FIXED else rng.randint(1, 9)):
            pose = []
            for y in range(height):
                x = rng.randint(0, 3)
                while x < width and rng.random() < 0.8:
                    length = rng.randint(1, width - x)
                    pose.append((x, y, length))
                    # Zero leaves adjacent runs, which the format allows.
                    x += length + rng.randint(0, 3)
            poses.append(pose)
        layers.append((clock, poses))
    return build(width, height, clocks, layers)


class Judge(unittest.TestCase):
    """If these fail, the other tests prove nothing."""

    def test_notices_one_cell(self):
        clocks = [(6, 1, 0)]
        base = [(0, [[(0, 0, 4)], [(1, 0, 4)]]), (FIXED, [[(2, 0, 2)]])]
        full = build(8, 1, clocks, base)
        missing = build(8, 1, clocks, [(0, [[(1, 0, 3)], [(1, 0, 4)]]), base[1]])
        extra = build(8, 1, clocks, [(0, [[(0, 0, 5)], [(1, 0, 4)]]), base[1]])
        under = build(8, 1, clocks, [(0, [[(0, 0, 2)], [(1, 0, 4)]]), base[1]])
        self.assertEqual(differences(full, full), 0)
        self.assertGreater(differences(full, missing), 0)
        self.assertGreater(differences(full, extra), 0)
        self.assertEqual(differences(full, under), 0)

    def test_one_clock_at_a_time_covers_combinations(self):
        rng = random.Random(5)
        for _ in range(12):
            raw = random_program(rng)
            changed = trim(raw)
            a, b = lfb1.decode(raw), lfb1.decode(changed)
            for _ in range(60):
                turns = []
                for _ in a.clocks:
                    d = rng.randint(1, 2**32 - 1)
                    turns.append((rng.randrange(d), d))
                hidden = {i for i in range(len(a.clocks)) if rng.random() < 0.3}
                self.assertEqual(
                    a.draw(phases=turns, hidden=hidden),
                    b.draw(phases=turns, hidden=hidden),
                )


class Trim(unittest.TestCase):
    def same(self, before, after):
        self.assertEqual(differences(before, after), 0)
        a, b = lfb1.decode(before), lfb1.decode(after)
        for name in ("width", "height", "rate", "background", "clocks", "events"):
            self.assertEqual(getattr(a, name), getattr(b, name))
        shape = lambda p: [(v.ink, v.clock, len(v.offsets)) for v in p.layers]
        self.assertEqual(shape(a), shape(b))
        self.assertLessEqual(len(list(every_run(after))), len(list(every_run(before))))

    def test_random_programs(self):
        rng = random.Random(2027)
        smaller = 0
        for _ in range(400):
            raw = random_program(rng)
            out = trim(raw)
            self.same(raw, out)
            self.assertEqual(out, trim(raw))
            smaller += len(list(every_run(out))) < len(list(every_run(raw)))
        self.assertGreater(smaller, 100)

    def test_covered_layer_loses_its_paint(self):
        poses = [[(x, 0, 3)] for x in range(4)]
        raw = build(8, 1, [(4, 1, 0)], [(0, poses), (FIXED, [[(0, 0, 8)]])])
        out = trim(raw)
        self.same(raw, out)
        self.assertEqual(runs(out)[0], [[]] * 4)

    def test_later_layer_on_the_same_clock_hides(self):
        # The cover follows the same turn, so it always sits on the same pose.
        poses = [[(x, 0, 2)] for x in range(4)]
        raw = build(8, 1, [(4, 1, 0)], [(0, poses), (0, poses)])
        out = trim(raw)
        self.same(raw, out)
        self.assertEqual(runs(out)[0], [[]] * 4)

    def test_keeps_what_a_host_can_show(self):
        half = [[(0, 0, 1)], []]
        thirds = [[(0, 0, 1)], [], [(0, 0, 1)]]
        # On its own schedule this clock reaches turns 0 and 1/2 only. A
        # supplied turn of 0.4 shows the first pose of two and the second of three.
        raw = build(4, 1, [(2, 1, 0)], [(0, half), (0, thirds)])
        self.assertTrue(covers(trim(raw), 0, 0, 0))
        # A zero step holds a clock, yet a host may still turn it.
        raw = build(4, 1, [(2, 0, 0)], [(0, half), (0, [[(0, 0, 1)], [(0, 0, 1)]])])
        self.same(raw, trim(raw))
        raw = build(4, 1, [(2, 0, 0)], [(0, [[], [(0, 0, 1)]]), (0, half)])
        self.assertTrue(covers(trim(raw), 0, 1, 0))
        # Another clock always covers this cell, until a host hides that clock.
        always = [[(0, 0, 4)], [(0, 0, 4)]]
        raw = build(4, 1, [(2, 1, 0), (2, 1, 0)], [(0, always), (1, always)])
        self.assertTrue(covers(trim(raw), 0, 0, 2))

    def test_stays_inside_the_cell_budget(self):
        # Joining both ends of every row under the cover would paint 64.3
        # million cells. Readers reject a program above 64 million.
        ends = [(x, y, 100) for y in range(720) for x in (0, 1620)]
        cover = [(100, y, 1520) for y in range(720)]
        raw = build(1720, 720, [(51, 1, 0)], [(0, [ends] * 51), (FIXED, [cover])])
        out = trim(raw)
        lfb1.decode(out)
        self.assertLessEqual(len(list(every_run(out))), len(list(every_run(raw))))

    def test_published_works(self):
        for path, limit in PACKS.items():
            with self.subTest(path.name):
                blob = path.read_bytes()
                out = pack(blob)
                self.same(body(blob), body(out))
                self.assertLessEqual(len(out), len(blob))
                small = convert(gzip.compress(body(blob)), "small")
                self.assertLessEqual(len(out), len(small))
                if limit:
                    self.assertLessEqual(len(out), limit)
                self.assertEqual(out, pack(blob))

    def test_accepts_lfd1(self):
        blob = (LIVING / "ferry/last-ferry.qfp.gz").read_bytes()
        small = convert(blob, "small")
        self.assertEqual(inflate(small)[:4], b"LFD1")
        out = pack(small)
        self.same(body(blob), body(out))
        self.assertLessEqual(len(out), len(small))

    def test_rejects_bad_input(self):
        raw = build(8, 1, [(4, 1, 0)], [(0, [[(0, 0, 2)]])])
        words = bytearray(raw)
        words[-4:] = struct.pack("<I", 9)  # past the row
        for bad in (raw[:-4], raw + bytes(4), bytes(words), b"QFP1" + raw[4:]):
            with self.assertRaises(ValueError):
                trim(bad)
            with self.assertRaises(ValueError):
                pack(gzip.compress(bad))
        with self.assertRaises((ValueError, zlib.error)):
            pack(raw)  # not gzip

    def test_command(self):
        source = LIVING / "crossing/glasswater.qfp.gz"
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "small.qfp.gz"
            command = [sys.executable, "-B", str(HERE / "trim.py"), str(source), str(target)]
            done = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(done.returncode, 0, done.stderr)
            self.assertIn(str(len(source.read_bytes())), done.stdout)
            self.assertIn(str(len(target.read_bytes())), done.stdout)
            self.same(body(source.read_bytes()), body(target.read_bytes()))
            before = target.read_bytes()
            again = subprocess.run(command, capture_output=True, text=True)
            self.assertNotEqual(again.returncode, 0)
            self.assertEqual(target.read_bytes(), before)
            bad = Path(folder) / "bad.gz"
            bad.write_bytes(b"not a pack")
            command[-2:] = [str(bad), str(Path(folder) / "never.gz")]
            self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)
            self.assertFalse((Path(folder) / "never.gz").exists())


if __name__ == "__main__":
    unittest.main()
