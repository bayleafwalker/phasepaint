"""Cross-check editable route assignment against emitted clock metadata."""

import json
from pathlib import Path

import numpy as np


def projection(info, folder):
    original = info["primary"]
    periods = info["periods"]
    if not (
        2 <= len(original) <= 5
        and 1 <= len(periods) <= len(original)
        and all(type(n) is int and 1 <= n <= 384 for n in periods + original)
    ):
        raise ValueError("invalid paths")
    if "sharedPaths" not in info:
        if len(periods) != len(original):
            raise ValueError("missing shared path metadata")
        return np.arange(len(original))
    meta = info["sharedPaths"]
    path = Path(folder) / "paths.json"
    if path.stat().st_size > 4096:
        raise ValueError("oversize paths")
    document = json.loads(path.read_text())
    refs = document["paths"]
    if (
        type(document.get("version")) is not int
        or document["version"] != 1
        or meta.get("version") != 1
        or type(refs) is not list
        or len(refs) != len(original)
        or not all(type(v) is int and 1 <= v <= len(refs) for v in refs)
        or refs[0] != 1
        or any(refs[v - 1] != v for v in refs)
    ):
        raise ValueError("invalid assignment")
    leads = sorted(set(refs))
    clocks = [leads.index(v) for v in refs]
    if (
        meta["leaders"] != leads
        or meta["regionClocks"] != [v + 1 for v in clocks]
        or len(meta["originalPeriods"]) != len(refs)
        or len(meta["originalPassages"]) != len(refs)
        or [meta["originalPeriods"][r - 1] for r in leads] != periods
        or [meta["originalPassages"][r - 1] for r in leads] != info["passages"]
    ):
        raise ValueError("path metadata mismatch")
    return np.array(clocks)
