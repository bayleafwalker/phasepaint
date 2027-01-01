"""Repaint CPU playback reports without the SDK, a browser or native libraries."""
import argparse
import base64
import struct
import json
import math
import sys
import zlib

import request
from lfb1 import require, uint


def ms(value):
    return type(value) in (float, int) and 0 <= value <= 2**53


def unpack(report):
    """Expand v4 positions independently of elapsed time and the renderer."""
    samples, trace, witnesses = report.get("samples"), report.get("trace"), report.get("witnesses")
    require("rows" not in report and uint(samples, 32) and 1 <= samples <= 300000
            and type(trace) is str and len(trace) <= 4 * ((17 * samples + 2) // 3)
            and type(witnesses) is list and len(witnesses) <= 31, "bad packed header")
    data = base64.b64decode(trace, validate=True)
    require(samples < len(data) <= samples * 17 and (len(data) - samples) % 16 == 0
            and data[0] == 1 and uint(report.get("crc32"), 32)
            and zlib.crc32(data) == report["crc32"], "damaged trace")
    captures = {}
    last = -1
    for item in witnesses:
        require(type(item) is dict and item.keys() == {"offset", "rgbaCRC32", "events"}
                and uint(item["offset"], 32) and last < item["offset"] < samples
                and data[item["offset"]] & 1, "bad witness")
        last = item["offset"]
        captures[last] = item
    rows = []
    pos = samples
    for offset, flag in enumerate(data[:samples]):
        require(flag <= 3, "reserved trace flags")
        if flag & 2:
            require(rows and rows[-1]["next"] is None, "unexpected wake")
            rows[-1]["next"] = offset
        if flag & 1:
            require((not rows or rows[-1]["next"] is not None) and pos + 16 <= len(data),
                    "unexpected draw")
            at, cost = struct.unpack_from("<dd", data, pos)
            pos += 16
            rows.append(dict(captures.get(offset, {}), offset=offset, atMs=at, submitMs=cost, next=None))
    require(pos == len(data), "trailing trace")
    return dict(report, version=3, rows=rows)


def verify(edition, report, *, scan_holds=False, scan_poses=False):
    require(type(report) is dict, "expected object")
    if type(report.get("version")) is int and report["version"] == 4:
        report = unpack(report)
    version = report.get("version")
    require(uint(version, 8) and version in (1, 2, 3), "unknown version")
    raw = report.get("request")
    require(type(raw) is list and len(raw) <= request.MAX_REQUEST and
            all(uint(b, 8) for b in raw), "invalid saved view")
    q = edition.restore(bytes(raw))
    hz = report.get("hz")
    p = edition.program
    require(report.get("format") == edition.format and uint(hz, 32) and
            hz == (p.rate if isinstance(p, request.lfb1.Program) else p.hz), "wrong edition")
    rows = report.get("rows")
    require(type(rows) is list and rows and all(type(r) is dict for r in rows), "missing rows")
    if "panorama" in report:
        work = report["panorama"]
        size = q.size[0] * q.size[1]
        draws = sum(r.get("draw") is True for r in rows) if version == 1 else len(rows)
        require(edition.format == "PN01" and type(work) is dict
                and work.get("mode") in ("full", "retained") and uint(work.get("pixelsDrawn"), 53)
                and size <= work["pixelsDrawn"] <= draws * size
                and (work["mode"] != "full" or work["pixelsDrawn"] == draws * size), "invalid panorama work")
    if "presentation" in report:
        work = report["presentation"]
        size = q.size[0] * q.size[1]
        draws = sum(r.get("draw") is True for r in rows) if version == 1 else len(rows)
        require(edition.format in ("QFP1", "QFP2", "LFD1", "LFB1") and type(work) is dict
                and work.get("mode") in ("full", "retained")
                and uint(work.get("linearBytes"), 53) and work["linearBytes"] > 0 and work["linearBytes"] % 65536 == 0
                and uint(work.get("uploadPixels"), 53) and size <= work["uploadPixels"] <= draws * size
                and uint(work.get("uploadCalls"), 53) and 1 <= work["uploadCalls"] <= 32 * draws
                and (work["mode"] != "full" or
                     (work["uploadPixels"] == draws * size and work["uploadCalls"] == draws)), "invalid presentation work")
    remaining = 2**64 - q.sample
    checks = scanned = 0

    def render(offset):
        record = edition.save(q.sample + offset, crop=q.crop, size=q.size, holds=dict(q.holds))
        return edition.evaluate(record)

    def witness(row, offset, result):
        pixels, events = result
        crc = row.get("rgbaCRC32")
        require(uint(crc, 32) and crc == zlib.crc32(pixels), f"pixel mismatch at {offset}")
        require(row.get("events") == list(events), f"event mismatch at {offset}")

    if version == 1:
        require(not scan_poses, "pose scan requires a timed run")
        require(len(rows) == min(60, remaining), "incomplete playback")
        deadline = q.sample
        for i, row in enumerate(rows):
            sample = q.sample + i
            draw = deadline is not None and sample >= deadline
            require(row.get("draw") is draw, f"draw mismatch at {i}")
            if draw:
                value = row["deadline"]
                if value is not None:
                    require(type(value) is str and 1 <= len(value) <= 20 and value.isascii()
                            and value.isdecimal() and str(int(value)) == value
                            and sample < int(value) < 2**64, "invalid deadline")
                deadline = None if value is None else int(value)
            require(row["deadline"] == (None if deadline is None else str(deadline)),
                    "deadline changed without draw")
            result = render(i)
            witness(row, i, result)
            if draw:
                displayed = result
            else:
                require(result == displayed, f"missed change at {i}")
                scanned += 1
            checks += 1
    else:
        seconds = report.get("seconds") if version == 3 else 30
        require(uint(seconds, 16) and seconds in (30, 120, 300), "invalid duration")
        samples = min(remaining, hz * seconds)
        require(uint(report.get("samples"), 32) and report["samples"] == samples
                and len(rows) <= samples, "wrong sample window")
        elapsed = report.get("elapsedMs")
        require(ms(elapsed) and elapsed >= samples * 1000 / hz, "short run")
        if version == 3:
            wakes = report.get("wakes")
            require(type(wakes) is dict and all(uint(wakes.get(k), 53) for k in ("frames", "timers"))
                    and uint(wakes.get("retries", 0), 53)
                    and wakes.get("retries", 0) <= wakes["timers"] // 2
                    and len(rows) <= wakes["frames"] + wakes["timers"] < 2**53, "bad wakes")
        earliest = due = 0
        bucket = -1
        if scan_poses:
            previous = None
            by_submit = after_submit = 0
            runs = missed = delayed = longest = stale = stale_events = 0
            submitted = True
        for i, row in enumerate(rows):
            at, cost, start = row.get("atMs"), row.get("submitMs"), row.get("offset")
            require(ms(at) and ms(cost) and (i or at == 0) and at + 1e-6 >= earliest
                    and at + cost <= elapsed + 1e-6, "invalid submission time")
            earliest = at + cost
            require(uint(start, 32) and due <= start < samples
                    and start == math.floor(at * hz / 1000), "invalid offset")
            due = samples if row["next"] is None else row["next"]
            require(uint(due, 32) and start < due <= samples and row["next"] != samples,
                    "invalid wake")
            current = math.floor(at / (1000 * (seconds // 30)))
            check = current != bucket or i == len(rows) - 1
            bucket = current
            if scan_poses:
                # Replay every gap, including an unsubmitted final pose.
                stop = rows[i+1].get("offset") if i+1 < len(rows) else samples
                require(uint(stop, 32) and due <= stop <= samples, "invalid offset")
                for offset in range(start, stop):
                    pixels, events = render(offset)
                    if pixels != previous:
                        missed += not submitted
                        runs += 1
                        first = offset
                        submitted = False
                        previous = pixels
                    if offset == start:
                        if check:
                            witness(row, start, (pixels, events))
                            checks += 1
                        if not submitted and first != offset:
                            delayed += 1
                            longest = max(longest, offset-first)
                        submitted = True
                        displayed, active = pixels, events
                    elif offset < due:
                        require(pixels == displayed and events == active, f"missed change at {offset}")
                        scanned += 1
                    elif earliest * hz >= (offset + 1) * 1000:
                        by_submit += 1
                    else:
                        after_submit += 1
                    stale += pixels != displayed
                    stale_events += events != active
            elif check or scan_holds and due > start + 1:
                result = render(start)
                if check:
                    witness(row, start, result)
                    checks += 1
                if scan_holds:
                    for offset in range(start + 1, due):
                        require(render(offset) == result, f"missed change at {offset}")
                        scanned += 1
    audit = {"format": edition.format, "witnesses": checks, "heldSamplesChecked": scanned}
    if scan_poses:
        audit.update(expiredBySubmit=by_submit, expiredAfterSubmit=after_submit)
        audit["poses"] = dict(runs=runs, missed=missed + (not submitted), delayed=delayed,
                              maxDelaySamples=longest, staleSamples=stale, staleEventSamples=stale_events)
    return audit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("painting")
    parser.add_argument("report")
    parser.add_argument("--scan-holds", action="store_true", help="repaint every promised hold in timed runs")
    parser.add_argument("--scan-poses", action="store_true", help="compare every timed sample with the last submission")
    args = parser.parse_args()
    data = request.read(args.report, 8 << 20)
    require(len(data) <= 8 << 20, "oversized report")
    report = json.loads(data, object_pairs_hook=request.unique_object)
    edition = request.decode(request.read(args.painting, request.WIRE))
    print(json.dumps(verify(edition, report, scan_holds=args.scan_holds, scan_poses=args.scan_poses)))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, RecursionError, OSError) as exc:
        sys.exit(f"Playback failed: {exc}")
