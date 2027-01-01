import unittest
import base64
import struct
from zlib import crc32

import playback
import request
from test_lfb1 import example, event, pack


class Playback(unittest.TestCase):
    def setUp(self):
        self.edition = request.decode(pack(example([event("lamp")], clocks=((4, 1, 0),))))

    def witness(self, sample):
        pixels, events = self.edition.evaluate(self.edition.save(sample))
        return dict(rgbaCRC32=crc32(pixels), events=list(events))

    def timed(self, version=3):
        data = dict(format="LFB1", request=list(self.edition.save()), version=version, hz=1,
                    samples=30, elapsedMs=30001, rows=[
                        dict(offset=i, atMs=i*1000, submitMs=1, next=i+1 if i<29 else None,
                             **self.witness(i)) for i in range(30)])
        if version == 3:
            data.update(seconds=30, wakes=dict(timers=30, frames=0))
        return data

    def test_timed(self):
        for version in (2, 3):
            data = self.timed(version)
            self.assertEqual(playback.verify(self.edition, data)["witnesses"], 30)
            # Omit an event-only change, retaining plausible sample times.
            del data["rows"][1]
            data["rows"][0]["next"] = 2
            with self.assertRaisesRegex(ValueError, "missed change"):
                playback.verify(self.edition, data, scan_holds=True)

    def test_pose_scan(self):
        data = self.timed()
        # Poses change on even boundaries. The event also toggles on odd samples.
        del data["rows"][6:8]
        del data["rows"][2]
        del data["rows"][-2:]
        # Exactly sample 2 and the final two samples have closed by
        # submission end. Both skipped middle samples close afterward.
        data["rows"][1]["submitMs"] = 2000
        data["rows"][-1]["submitMs"] = 3000
        report = playback.verify(self.edition, data, scan_poses=True)
        self.assertEqual(report["expiredBySubmit"], 3)
        self.assertEqual(report["expiredAfterSubmit"], 2)
        audit = report["poses"]
        self.assertEqual(audit["runs"], 15)
        self.assertEqual(audit["missed"], 2)
        self.assertEqual(audit["delayed"], 1)
        self.assertEqual(audit["maxDelaySamples"], 1)
        self.assertEqual(audit["staleSamples"], 5)
        self.assertEqual(audit["staleEventSamples"], 2)
        data["rows"][1]["next"] = 3
        with self.assertRaisesRegex(ValueError, "missed change"):
            playback.verify(self.edition, data, scan_poses=True)

    def test_fixed(self):
        data = dict(format="LFB1", request=list(self.edition.save()), version=1, hz=1,
                    rows=[dict(draw=True, deadline=str(i+1), **self.witness(i)) for i in range(60)])
        self.assertEqual(playback.verify(self.edition, data)["witnesses"], 60)
        data["rows"][0]["deadline"] = "2"
        data["rows"][1]["draw"] = False
        with self.assertRaisesRegex(ValueError, "missed change"):
            playback.verify(self.edition, data)
        data["rows"][1]["events"] = data["rows"][0]["events"]
        with self.assertRaisesRegex(ValueError, "event mismatch"):
            playback.verify(self.edition, data)

    def test_invalid(self):
        for key, value in [("format","LFD1"), ("version",True), ("hz",True), ("seconds",60),
                           ("wakes",{}), ("wakes",dict(frames=30,timers=1,retries=1)), ("samples",29), ("elapsedMs",0), ("request",[256])]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                playback.verify(self.edition, dict(self.timed(), **{key:value}))
        for key, value in [("offset",2), ("next",30), ("atMs",float("nan")), ("submitMs",-1),
                           ("rgbaCRC32",0), ("events",["bad"])]:
            data = self.timed()
            data["rows"][1][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                playback.verify(self.edition, data)

    def test_packed(self):
        data = self.timed()
        rows = data.pop("rows")
        timings = b"".join(struct.pack("<dd", row["atMs"], row["submitMs"]) for row in rows)
        witnesses = [dict(offset=i, **self.witness(i)) for i in range(30)]

        def packed(flags):
            raw = bytes(flags) + timings
            return dict(data, version=4, witnesses=witnesses, crc32=crc32(raw),
                        trace=base64.b64encode(raw).decode())

        good = packed([1]+[3]*29)
        self.assertEqual(playback.verify(self.edition, good)["witnesses"], 30)
        for bad in (dict(good, crc32=0), dict(good, samples=300001), dict(good, rows=[]),
                    dict(good, witnesses=witnesses[::-1]), dict(good, trace="!"),
                    packed([3]+[3]*29), packed([1,1]+[3]*28), packed([1,5]+[3]*28)):
            with self.assertRaises(ValueError):
                playback.verify(self.edition, bad)
