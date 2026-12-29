"""Measure actual runs of over-contrast at the paged player's 12 Hz cadence."""

import json
import subprocess

import numpy as np


def schedule(periods, module):
    """Two minutes from startup, fast daylight, maximum variation, no holds."""
    js = """
    const fs=require('node:fs')
    const {current_phase}=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(process.argv[1]))).exports
    const periods=JSON.parse(process.argv[2])
    console.log(JSON.stringify(Array.from({length:1440},(_,t)=>{
      const ms=Math.ceil(t*1000/12)
      return [Math.floor(ms*1024/120000),...periods.map((p,i)=>
        current_phase(BigInt(ms),i,71,100,12,p,1,0,0xffffffff)>>>0)]
    })))
    """
    rows = np.array(json.loads(subprocess.check_output(
        ["node", "-e", js, module, json.dumps(periods)]
    )))
    if (rows.shape != (1440, 1 + len(periods)) or np.any(rows < 0)
            or np.any(rows >= [1024, *periods])):
        raise ValueError("invalid driver schedule")
    return rows


def summarize(above):
    if above.ndim != 2 or not above.size or above.dtype != bool:
        raise ValueError("expected nonempty sample by edge flags")
    held = np.zeros(above.shape[1], dtype=int)
    longest = None
    for tick, flags in enumerate(above):
        held = (held + 1) * flags
        edge = int(held.argmax())
        duration = int(held[edge])
        if duration and (not longest or duration > longest["ticks"]):
            longest = dict(edge=edge, start=tick + 1 - duration, ticks=duration)
    return dict(edges=int(above.any(axis=0).sum()), edgeTicks=int(above.sum()),
                frames=int(above.any(axis=1).sum()), longest=longest)
