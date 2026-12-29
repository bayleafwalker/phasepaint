"""Compare the uncut world to the nine assembled native print tiles."""
from pathlib import Path
import numpy as np
import subprocess
import sys
from tiles import sparks, ink
from engrave import COLORS, FIRE, PERIODS, W, H

out=Path(sys.argv[1])
base=np.array(list(map(ink,COLORS)),dtype='<u4')[np.load(out/'plate.npy')].ravel()
runs=np.memmap(out/'streams',mode='r',dtype='<u4').reshape(-1,3)
ash=sparks()
for sample in [0,71,163,177,204,3599]:
    expected=base.copy()
    for channel,(n,offset) in enumerate(zip(PERIODS,[21,63,109,37])):
        key=channel<<16 | (sample+offset)%n
        for a,b,v in runs[(runs[:,2]&0xff00ff)==key]:
            expected[a:b]=ink(FIRE[((int(v)>>8)&255)-1])
    for y,a,b,_ in ash[ash[:,3]==(sample%720)//2]:
        expected[y*W+a:y*W+b]=ink('ffde78')
    actual=subprocess.check_output(['sdk/tiles/render',out,str(sample),'1'])
    if len(actual)!=W*H*4 or actual!=expected.tobytes():
        raise ValueError(f'Native cuts changed the uncut print at {sample}')
    print('Uncut match',sample)
