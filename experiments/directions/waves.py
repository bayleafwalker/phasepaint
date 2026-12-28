"""Bake a sum of travelling waves to one periodic score. No second clock opcode."""
import argparse
from pathlib import Path
import numpy as np
from sunlight import T
from convert import GRID, fit, measure, pack


def waves(count, seed=11):
    if count not in (1, 2, 3, 6):
        raise ValueError('expected one, two, three or six waves')
    y,x=np.indices(GRID)
    theta=np.arange(T)*2*np.pi/T
    rng=np.random.default_rng(seed)
    field=np.zeros((x.size,T))
    for _ in range(count):
        speed=rng.choice([1,2,3,4,6,8])
        angle=rng.uniform(-.6,.6)+np.pi/2
        k=2*np.pi/rng.uniform(9,40)
        phase=k*(np.cos(angle)*x+np.sin(angle)*y)
        field+=np.cos(phase.ravel()[:,None]-speed*theta)/count
    return np.repeat(np.rint(127.5+110*field).astype(np.uint8)[...,None],3,axis=-1)


if __name__ == '__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('output',type=Path)
    p.add_argument('--waves',type=int,default=2)
    p.add_argument('--curves',type=int,default=16)
    p.add_argument('--phases',type=int,default=16)
    args=p.parse_args()
    traces=waves(args.waves)
    model=fit(traces,args.curves,phases=args.phases)
    with args.output.open('xb') as f:
        f.write(pack(*model))
    print(measure(traces,model))
