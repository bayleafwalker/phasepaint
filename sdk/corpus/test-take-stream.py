"""Simulate early timers and delayed host work without a wall-clock dependency."""
import unittest
from unittest.mock import patch

from take_stream import follow


class Clock:
    def __init__(self):
        self.now = 456000
        self.sleeps = []

    def monotonic_ns(self):
        return self.now

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        # One early return, then an overshoot of three source intervals.
        self.now += round(seconds*1e9) + (-1000 if len(self.sleeps) == 1 else 30000)


def sample(us):
    return (1, 1), b'rgba', [], us+10, 4


class Timeline(unittest.TestCase):
    def test_seek_after_late_wake(self):
        timer = Clock()
        with patch('take_stream.time', timer):
            rows = list(follow(sample, 100, 145, realtime=True))
        self.assertEqual([r[0] for r in rows], [100, 140])
        self.assertEqual(timer.sleeps, [0.00001, 0.000001])

    def test_slow_consumer_and_stop(self):
        timer = Clock()
        with patch('take_stream.time', timer):
            steps = follow(sample, 100, 200, realtime=True)
            self.assertEqual(next(steps)[0], 100)
            timer.now += 75000
            self.assertEqual(next(steps)[0], 175)
            timer.now += 95000
            self.assertEqual(list(steps), [])
        self.assertEqual(timer.sleeps, [])

    def test_no_deadline(self):
        rows = list(follow(lambda us: ((1, 1), b'rgba', [], None, 4), 0, 2**64))
        self.assertEqual(len(rows), 1)


if __name__ == '__main__':
    unittest.main()
