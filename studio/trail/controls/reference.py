"""Direct source-span oracle, independent of the delivery decoder and patches."""
from hashlib import sha256
from pathlib import Path
from PIL import Image
import numpy as np
import sys,json
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from waymarks import illuminate

src=Path(sys.argv[1])
bare=Image.open(src/'bare.png')
def frame(t,rain,hold,mask):
    rgba=np.array(illuminate(bare.copy(),mask).convert('RGBA')).view('<u4').reshape(2160,3840)
    for i in range(9):
        x,y=i%3*1280,i//3*720
        tile=rgba[y:y+720,x:x+1280]
        words=np.fromfile(src/f'{i}.lfb','<u4')
        assert tuple(words[1:5])==(1280,720,60,24)
        at=8+24*3
        for _ in range(words[5]):
            ink,k,count=map(int,words[at:at+3])
            if not rain<=k<3:
                d,s,o=map(int,words[8+k*3:11+k*3])
                sample=hold if k==3 and hold is not None else t
                slot=at+3+((sample*s+o)%d)*count//d
                for a,b in words[words[slot]:words[slot+1]].reshape(-1,2).tolist():
                    row,col=divmod(a,1720)
                    tile[row,col:col+b-a]=ink
            at=int(words[at+3+count])
    return sha256(rgba.tobytes()).hexdigest()

cases=[(0,3,None,15),(617,3,None,15),(3599,0,617,15),(3599,0,617,7),
       (3599,1,617,6),(3599,2,617,0),(3599,3,None,15)]
print(json.dumps([frame(*case) for case in cases]))
