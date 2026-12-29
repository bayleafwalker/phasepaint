"""Measure all adjacent independent pose pairs under every River hours light."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "experiments/signals"))
from falls import read, window
from falls_review import interfaces


def grade(values, module):
    """Use the actual Blood ink transform, batching unique RGB triples only."""
    unique, inverse = np.unique(values.reshape(-1, 3), axis=0, return_inverse=True)
    js = """
    const fs=require('node:fs')
    const {ink}=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(process.argv[1]))).exports
    const input=fs.readFileSync(0),out=Buffer.alloc(input.length*1024)
    for(let slot=0;slot<1024;slot++)
      for(let i=0;i<input.length;i+=3)
        out.writeUIntLE(ink(input.readUIntLE(i,3)|0xff000000,slot)&0xffffff,slot*input.length+i,3)
    fs.writeFileSync(1,out)
    """
    raw = subprocess.check_output(["node", "-e", js, module], input=unique.tobytes())
    table = np.frombuffer(raw, np.uint8).reshape(1024, -1, 3)
    if not np.array_equal(table[0], unique):
        raise ValueError("noon is not identity")
    return table, inverse.ravel()


def scan(left, right, a, b, module):
    sizes = [len(v) for v in (left, right, a, b)]
    table, ids = grade(np.concatenate((left, right, a, b)), module)
    ids = ids.reshape(sum(sizes), -1)
    peak, failures, slots, seen = None, 0, 0, 0
    for slot, lookup in enumerate(table):
        x, y, u, v = np.split(
            lookup[ids].astype(np.float64).reshape(len(ids), -1), np.cumsum(sizes)[:-1]
        )
        cap = np.square(x - y).sum(axis=1).max()
        # Integer sums and products remain exact in double precision at this size.
        energy = (u * u).sum(1)[:, None] + (v * v).sum(1) - 2 * (u @ v.T)
        over = int((energy > cap).sum())
        failures += over
        slots += bool(over)
        seen += energy.size
        i, j = np.unravel_index(energy.argmax(), energy.shape)
        top = float(np.sqrt(energy[i, j] / u.shape[1]))
        src = float(np.sqrt(cap / u.shape[1]))
        if peak is None or top - src > peak[0]:
            peak = (top - src, slot, int(i), int(j), top, src)
            if np.square(u[i] - v[j]).sum() != energy[i, j]:
                raise AssertionError("cross-product disagreement")
    return dict(
        pairs=seen,
        above=failures,
        slots=slots,
        worst=dict(zip(["margin", "slot", "a", "b", "output", "source"], peak)),
    )


def main(args):
    info = json.loads((args.folder / "report.json").read_text())
    pack = args.folder / "demo.qfp.gz"
    if hashlib.sha256(pack.read_bytes()).hexdigest() != info["packSHA256"]:
        raise ValueError("pack and report differ")
    periods = info["periods"]
    if info.get("primary") != [47, 48, 49, 50, 51] or info.get("maps", {}).get(
        "changedOwners", 0
    ):
        raise ValueError("requires original River hours ownership")
    if periods != [144, 148, 138, 139, 142]:
        raise ValueError("unexpected period vector")
    clip = read(args.source, 320, 114, 12, 0)
    at, regions, _ = window(clip, info["primary"], info["braidSamples"])
    if hashlib.sha256(clip[at : at + 51]).hexdigest() != info["sha256"]:
        raise ValueError("wrong clip")
    ref = clip[at : at + 47]
    raw = subprocess.check_output(
        [args.player, "--crop-stream", "demo", str(max(periods))],
        env=dict(os.environ, PP_PACK_DIR=str(args.folder.resolve()), PP_EVENT_LOG=""),
    )
    actual = np.frombuffer(raw, np.uint8).reshape(max(periods), 180 * 320, 4)[:, :, :3]
    camera = ref.reshape(47, -1, 3)
    results = []
    for i, j, p, q in interfaces(ref, regions):
        results.append(
            scan(
                camera[:, p],
                camera[:, q],
                actual[: periods[i], p],
                actual[: periods[j], q],
                args.module,
            )
        )
    if sum(r["pairs"] for r in results) != 80656 * 1024:
        raise AssertionError("missing boundary or light")
    print(json.dumps(results))
    if args.strict and any(r["above"] for r in results):
        raise SystemExit("daylight boundary exceeds reference")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--player", required=True)
    parser.add_argument("--strict", action="store_true")
    parser.add_argument(
        "--module", type=Path, default=ROOT / "studio/current/current.wasm"
    )
    main(parser.parse_args())
