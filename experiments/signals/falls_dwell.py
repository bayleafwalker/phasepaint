"""Duration and severity under the River hours two-minute playback profile."""

import json
import subprocess
from pathlib import Path

import numpy as np
from reel import check


def schedule(periods):
    # Keep the compiler independent of the assurance implementation.
    module = Path(__file__).resolve().parents[2] / "studio/current/current.wasm"
    js = """
    const fs=require('node:fs')
    const {current_phase:phase}=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(process.argv[1]))).exports
    const periods=JSON.parse(process.argv[2])
    const data=Buffer.alloc(1440*(periods.length+1)*2)
    let pos=0
    for(let i=0;i<1440;i++){
      const ms=Math.floor((i*1000+11)/12)
      pos=data.writeUInt16LE(Math.floor(ms*1024/120000),pos)
      for(const [clock,period] of periods.entries()){
        const n=phase(BigInt(ms),clock,71,100,12,period,1,0,0xffffffff)>>>0
        pos=data.writeUInt16LE(n,pos)
      }
    }
    fs.writeFileSync(1,data)
    """
    data = subprocess.check_output(["node", "-e", js, module, json.dumps(periods)])
    table = np.frombuffer(data, "<u2").reshape(1440, len(periods) + 1)
    check(np.all(table < [1024, *periods]), "invalid dwell schedule")
    return table.T


def charges(excess):
    """Charge length, positive contrast, severe peaks and consecutive exposure."""
    over = excess > 0
    positive = np.maximum(excess, 0)
    ticks = np.arange(1, excess.shape[1] + 1, dtype=np.int32)
    last_clear = np.maximum.accumulate((~over) * ticks, axis=1)
    # A run of length k adds k*(k-1)/2 ordered pairs, without joining
    # a tail to the first sample of the observation window.
    pairs = (ticks - last_clear - over).sum(axis=1)
    return (
        over.sum(1)
        + 0.5 * positive.sum(1)
        + 0.1 * np.square(positive).sum(1)
        + 0.15 * pairs
    )


def dwell_cost(risk, excess, left, right, poses_a, poses_b, slots):
    """Bound temporary matrices independently of the size of the candidate set."""
    cost = np.zeros_like(risk)
    a, b = np.nonzero((risk > 0) & (risk <= risk[0, 0]))
    x = left[:, poses_a]
    y = right[:, poses_b]
    for first in range(0, len(a), 96):
        i = a[first : first + 96]
        j = b[first : first + 96]
        cost[i, j] = charges(excess[x[i], y[j], slots])
    return cost
