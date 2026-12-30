"""Replay a PR01 conformance corpus on a standalone Python host."""
import argparse
import base64
import json

import request
from lfb1 import require


def replay(stream):
    header = json.loads(stream.readline(1024))
    require(header in ({"version": 1, "profile": "layered-pr01"},
                       {"version": 1, "profile": "indexed-pr01"}), "bad corpus header")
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
            require(isinstance(edition.program, request.indexed.Indexed) ==
                    (header["profile"] == "indexed-pr01"), "wrong profile")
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
