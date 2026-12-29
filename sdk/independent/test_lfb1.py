import struct
import unittest
from pathlib import Path
from zlib import crc32

import lfb1

FIXTURES = Path(__file__).resolve().parents[2] / "experiments/living/lifeblood/programs"
BG, RED, BLUE = 0xff000000, 0xff0000ff, 0xffff0000


def pack(words):
    return struct.pack(f"<{len(words)}I", *words)


def event(name, a=3, b=4, c=1, e=4):
    return [0, a, b, c, e, len(name), *map(ord, name), *([0xffffffff] * (48 - len(name)))]


def example(events=(), layers=None, clocks=((4, 0, 0),), width=3, height=2):
    if layers is None:
        layers = [
            (RED, 64, [[0, 2, 2, 3, 1720, 1723]]),
            (BLUE, 0, [[], [1721, 1722]]),
        ]
    words = [0x3142464c, width, height, 1, len(clocks), len(layers), len(events), BG]
    for record in (*clocks, *events):
        words.extend(record)
    for ink, clock, poses in layers:
        words.extend([ink, clock, len(poses)])
        words.append(len(words) + len(poses) + 1)
        for pose in poses:
            words.append(words[-1] + len(pose))
        for pose in poses:
            words.extend(pose)
    return words


class Reproduction(unittest.TestCase):
    def test_north_mole(self):
        p = lfb1.load(FIXTURES / "north-mole.qfp.gz")
        self.assertEqual((p.width, p.height, p.rate, len(p.layers)), (96, 48, 144, 46))
        self.assertEqual(p.clocks, ((720, 1, 0), (192, 1, 36)))
        for sample, crc, active in [
            (0, 0x25303589, False), (288, 0xcea074d0, True),
            (299, 0xcea074d0, True), (300, 0xd8ec5b4f, False),
            (10**9, 0xdc161c13, False), (2**64 - 1, 0x316d0225, False),
        ]:
            with self.subTest(sample=sample):
                self.assertEqual(crc32(p.draw(sample)), crc)
                self.assertEqual(p.events_at(sample), ("passing-light",) if active else ())
        for turn, active in [((2, 5), True), ((5, 12), False)]:
            phases = [turn, (0, 1)]
            self.assertEqual(crc32(p.draw(phases=phases)), 0x5de9449d)
            self.assertEqual(p.mask(phases=phases), int(active))
        self.assertEqual(crc32(p.draw(288, crop=(1, 0, 16, 12), size=(96, 48))), 0x3e76b300)

    def test_reed_light(self):
        p = lfb1.load(FIXTURES / "reed-light.qfp.gz")
        for t in (0, 29, 2**64 - 1):
            frame = p.draw(t)
            self.assertEqual(len(frame), 4 * p.width * p.height)
            self.assertEqual(frame, p.draw(phases=p.resolve(t)))
            self.assertEqual(p.draw(t, crop=(0, 0, 1, 1)), frame[:4])


class Evaluation(unittest.TestCase):
    def test_coverage_palette_and_packing(self):
        p = lfb1.decode(pack(example()))
        phases = [(1, 2)]
        self.assertEqual(p.draw(), pack([RED] * 6))
        self.assertEqual(p.stack(1, 1, phases=phases), 3)
        self.assertEqual(p.stack(2, 1, phases=phases), 1)
        self.assertEqual(p.draw(phases=phases, palette=[RED, BLUE, BG]),
                         pack([BLUE] * 4 + [BG, BLUE]))
        self.assertEqual(p.draw(phases=phases), pack([RED] * 4 + [BLUE, RED]))
        self.assertEqual(p.draw(phases=phases, size=(1, 1)), pack([BLUE]))

    def test_wrap_and_file_order(self):
        p = lfb1.decode(pack(example([event("z-0"), event("a", 0, 1, 1, 2)])))
        for n, names in enumerate([("z-0", "a"), ("a",), (), ("z-0",)]):
            self.assertEqual(p.events_at(phases=[(n, 4)]), names)

    def test_maximum_mask(self):
        p = lfb1.decode(pack(example([event(f"x{i}") for i in range(64)],
                                     [(RED, 64, [[0, 1]])] * 64)))
        self.assertEqual(p.stack(0, 0), 2**64 - 1)
        self.assertEqual(p.mask(), 2**64 - 1)

    def test_zero_clocks(self):
        p = lfb1.decode(pack(example(clocks=(), layers=[(BLUE, 64, [[]])])))
        self.assertEqual(p.draw(phases=[]), pack([BG] * 6))
        self.assertEqual(p.stack(0, 0), 0)

    def test_bad_queries(self):
        p = lfb1.decode(pack(example()))
        for kwargs in [dict(phases=v) for v in ([], [(1, 1)], [(0, 0)], [(-1, 2)],
                                                [(0, 2**32)], [(0.0, 1)])] + [
            dict(sample=-1), dict(sample=2**64), dict(size=(3441, 1)), dict(size=(0, 1)),
            dict(crop=(2, 1, 2, 1)), dict(crop=(1, 0, 0, 1)),
            dict(palette=[BG]), dict(palette=[RED, BLUE, 0]),
        ]:
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                p.draw(**kwargs)
        with self.assertRaises(ValueError):
            p.stack(3, 0)


class Validation(unittest.TestCase):
    def test_truncation_and_trailing(self):
        raw = pack(example([event("a")]))
        for end in range(len(raw)):
            with self.subTest(end=end), self.assertRaises(ValueError):
                lfb1.decode(raw[:end])
        with self.assertRaises(ValueError):
            lfb1.decode(raw + bytes(4))

    def test_records_and_offsets(self):
        original = example()
        for index, value in [(0, 1), (1, 1721), (2, 0), (3, 1001), (4, 65), (5, 0),
                             (6, 65), (7, 0), (8, 0), (9, 4), (10, 4), (11, 0), (12, 1),
                             (13, 4097), (14, 17), (15, 15), (15, 17), (15, 0xffffffff),
                             (-7, 64)]:
            words = original.copy()
            words[index] = value
            with self.subTest(index=index, value=value), self.assertRaises(ValueError):
                lfb1.decode(pack(words))

    def test_pose_limit(self):
        def long_layer(count):
            return pack(example(layers=[(RED, 0, [[]] * (count - 1) + [[0, 1]])]))
        p = lfb1.decode(long_layer(4096))
        self.assertEqual(p.stack(0, 0, phases=[(4095, 4096)]), 1)
        with self.assertRaisesRegex(ValueError, "invalid layer"):
            lfb1.decode(long_layer(4097))

    def test_unreachable_pose(self):
        for runs in [[2, 4], [2, 2], [3440, 3441], [1, 2, 0, 1], [0, 2, 1, 3], [0]]:
            with self.subTest(runs=runs), self.assertRaises(ValueError):
                lfb1.decode(pack(example(layers=[(RED, 0, [[], runs])])))

    def test_event_fields(self):
        for events in [[event("")], [event("A")], [event("2a")], [event("a_")],
                       [event("a"), event("a")], [event("a", 1, 2, 2, 4)],
                       [event("a", 1, 1)], [event("a", 1, 2, 1, 0)], [event("é")]]:
            with self.subTest(name=events[0][:7]), self.assertRaises(ValueError):
                lfb1.decode(pack(example(events)))

    def test_total_budget_counts_hidden_poses(self):
        # 64 * 625 * 1600 cells. One extra cell in an additional layer must fail.
        runs = [v for i in range(625) for v in (1720 * i, 1720 * i + 1600)]
        layers = [(BLUE, 0, [runs] * 64)]
        lfb1.decode(pack(example(layers=layers, width=1600, height=625)))
        layers.append((RED, 64, [[0, 1]]))
        with self.assertRaisesRegex(ValueError, "budget"):
            lfb1.decode(pack(example(layers=layers, width=1600, height=625)))


if __name__ == "__main__":
    unittest.main()
