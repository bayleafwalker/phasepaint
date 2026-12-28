"""Measure shipped clear-key RGB reconstruction on dry ground and sky."""
import gzip
from pathlib import Path
import sys
import numpy as np
from daylight import H,W,TIMES


def measure(path,folder):
    raw=gzip.decompress(path.read_bytes())
    ink=np.frombuffer(raw,np.uint8,count=W*H,offset=4)
    table=np.frombuffer(raw,np.uint8,offset=4+W*H).reshape(3,12,212,3)
    dry=ink<190
    errors=[]
    for i,minute in enumerate(TIMES):
        frame=np.fromfile(folder/f'clear-{minute}.rgba',np.uint8).reshape(H,W,4)[::-1,:,:3]
        delta=table[0,i,ink[dry]].astype(float)-frame.reshape(-1,3)[dry]
        errors.append(np.mean(delta**2))
    return np.sqrt(np.mean(errors)),np.sqrt(errors[6])


if __name__=='__main__':
    for name in ['noon-orchard','arrival-orchard','orchard']:
        day,noon=measure(Path(name+'.day.gz'),Path(sys.argv[1]))
        print(f'{name} day {day:.3f} noon {noon:.3f}')
