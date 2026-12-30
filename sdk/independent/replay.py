"""Replay a PR01 conformance corpus on a standalone Python host."""
import argparse
import base64
import json

import bounds
import request
from lfb1 import require


def replay(stream):
    header = json.loads(stream.readline(1024))
    profiles = {"layered-pr01": request.lfb1.Program, "indexed-pr01": request.indexed.Indexed,
                "panorama-pr01": request.panorama.Panorama}
    require(any(header == {"version": 1, "profile": name} for name in profiles),
            "bad corpus header")
    edition = None
    good = bad = 0
    while True:
        line = stream.readline(52 << 20)
        if not line:
            break
        require(line.endswith(b"\n"), "oversized or truncated row")
        row = json.loads(line, object_pairs_hook=request.unique_object)
        if "edition" in row:
            edition = request.decode(base64.b64decode(row["edition"], validate=True))
            require(isinstance(edition.program, profiles[header["profile"]]), "wrong profile")
            continue
        require(edition is not None, "missing edition")
        record = bytes.fromhex(row["request"])
        if row.get("reject") is True:
            try:
                edition.restore(record)
            except ValueError:
                bad += 1
                continue
            raise ValueError(f"case {good + bad} unexpectedly opened")
        for label in ("estimate", "playback"):
            if label in row:
                counts = bounds.work(edition, record, playback=label == "playback")
                require({k: counts[k] for k in ("writes", "edges")} == row[label],
                        f"{label} mismatch in case {good + bad}")
        pixels, events = edition.evaluate(record, hidden=row["hidden"])
        require(list(events) == row["events"], f"event mismatch in case {good + bad}")
        require(pixels == base64.b64decode(row["rgba"], validate=True),
                f"pixel mismatch in case {good + bad}")
        good += 1
    require(good and bad, "expected positive and negative witnesses")
    return good, bad


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("corpus")
    args = parser.parse_args()
    with open(args.corpus, "rb") as stream:
        accepted, rejected = replay(stream)
    print(f"{accepted} accepted, {rejected} rejected")
