"""Author a fuel lifetime in 48-second units on the timber ownership grid."""
import sys
import struct
import zlib
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from timber import carve


def ownership():
    full = np.zeros((2160,3840), dtype='u1')
    carve(full.copy(), full.astype('f'), 24, owners=full)
    return full[2::4,2::4].copy()


def score(owner=None):
    if owner is None:
        owner = ownership()
    y,x = np.indices(owner.shape, dtype='f')
    rng = np.random.default_rng(815)
    def noise(sigma):
        v = gaussian_filter(rng.standard_normal(owner.shape), sigma)
        return v/v.std()
    # Coals below the timber. Three islands survive the collapse.
    bed = ((y > 428 + 19*np.cos(x/62) + noise(6)*6) &
           (y < 488 + 12*np.sin(x/86) + noise(4)*7) &
           (x > 92+noise(4)*9) & (x < 804+noise(8)*13))
    life = np.zeros_like(x)
    life[bed] = (146 + 13*noise(7) + 10*noise(2) + 6*noise(.7))[bed]
    drop = np.zeros_like(x)
    settle = np.zeros_like(x)
    for i,angle,when in [(1,.166,78),(2,-.303,115),(3,-.56,101)]:
        # Fracture along the timber first. Neighbouring wedges fall together.
        t=x*np.cos(angle)+y*np.sin(angle)
        h=y*np.cos(angle)-x*np.sin(angle)
        segment = np.floor((t+2*noise(3))/44)
        loss = 16*np.sin(segment*5.7+i)+6*np.sin(h*.5+noise(5)) + 6*noise(7)
        field = when+loss+.38*(y-375)+2*noise(1)
        take = owner==i
        life[take]=field[take]
        # Neighbours along a break fall as one piece. Leave fragments of
        # different heights from the same billet on the grate.
        end = 467 + 14*np.sin(segment*3.1+i) + 10*np.sin(segment*.73)
        drop[take] = np.clip(np.round((end-y)*.71+noise(4)*1.8),0,195)[take]
        settle[take] = np.round(when+13*np.sin(segment*5.7+i)+19)[take]
    times = np.where(life>0,np.clip(np.rint(life),25,185),0)
    # Diffuse reflected colour on the masonry, independent of the recorded
    # outline of a particular hot flame. Keep the low hearth dark at the edges.
    glow = np.zeros_like(x)
    for cx,cy,sx,sy in [(240,350,120,112),(497,430,121,96),(674,350,100,150)]:
        glow += np.exp(-.5*((x-cx)/sx)**2-.5*((y-cy)/sy)**2)
    bounce = np.clip(np.round(glow*(51+6*noise(8)+2*noise(2))),0,110)
    return np.stack([times,drop,settle,bounce]).astype('u1')


if __name__=='__main__':
    source,dest=map(Path,sys.argv[1:])
    edition=(source/'edition.pt').read_bytes()
    if len(edition)!=128 or edition[:8]!=b'PT01'+bytes(4) or zlib.crc32(edition[:124])!=struct.unpack_from('<I',edition,124)[0]:
        raise ValueError('Expected a PT01 hearth')
    owner=ownership()
    raw=b'FC01'+edition+score(owner).tobytes()
    checksum=struct.pack('<I',zlib.crc32(raw))
    (dest/'fuel.bin').write_bytes(raw+checksum)
    raw=b'OW01'+checksum+owner.tobytes()
    (dest/'owners.bin').write_bytes(raw+struct.pack('<I',zlib.crc32(raw)))
