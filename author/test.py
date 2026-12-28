"""Public CLI regression checks. Pass the built paint executable."""
import gzip, json, os, subprocess as sp, sys, tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
tool=Path(sys.argv[1]).resolve(strict=True)
def run(*args,ok=True):
    p=sp.run([tool,*args],capture_output=True,text=True,timeout=120)
    if (p.returncode==0)!=ok:
        raise AssertionError((p.args,p.stdout,p.stderr))
    return p

with tempfile.TemporaryDirectory() as work:
    d=Path(work)
    code=d/'score.blood'
    pack=d/'custom.qfp.gz'
    # Every sixteenth tick is the same as zero, including tick 128.
    score="""priv fn key(x: u32, y: u32, rgba: u32, selected: bool) -> u32 {
    if selected && x==10 && y==11 { 0 } else { STILL }
}
priv fn ink(bank: u32, phase: u32) -> u32 { phase*15 }
priv fn step(tick: u32) -> u32 { tick%16 }
"""
    code.write_text(score.replace("tick%16","tick as u32"))
    msg=json.loads(run('check',code,ok=False).stdout)
    assert not msg['ok'] and msg['diagnostics'][0]['line']==5
    for bad in ['0','16']:
        code.write_text(score.replace('tick%16',bad))
        run('build',code,root/'demo.png','--out',pack,ok=False)
        assert not pack.exists()
    code.write_text(score)
    run('build',code,root/'demo.png','--out',pack)
    original=pack.read_bytes()
    run('build',code,root/'demo.png','--out',pack,ok=False)
    assert pack.read_bytes()==original
    album=d/'study.pfa'
    run('bundle',album,root/'blood-native/packs/demo.qfp.gz',pack)
    for i in [-1,2]:
        run('verify',album,'--index',str(i),ok=False)
    copy=d/'copy.gz'
    run('export',album,copy,'--index','1')
    assert gzip.decompress(copy.read_bytes())==gzip.decompress(original)
    blob=album.read_bytes()
    for broken in [blob[:12],blob+b'x',blob[:-1],blob[:12]+bytes([blob[12]^1])+blob[13:]]:
        album.write_bytes(broken)
        run('verify',album,ok=False)
    print("Blood diagnostics, 16-tick recurrence, frozen clock, pack publication and album damage passed")
    multi="""priv fn key(x: u32, y: u32, rgba: u32, selected: bool) -> u32 {
    if y == 0 && x < 64 { lane(x,0) } else { STILL }
}
priv fn shade(track: u32, bank: u32, phase: u32) -> u32 { track*256+phase }
priv fn advance(track: u32, tick: u32) -> u32 { (tick/(1+track%2))%16 }
"""
    target=d/'lanes.gz'
    args=('build',code,root/'demo.png','--tracks','64','--out',target)
    for old,new,why in [('lane(x,0)','lane(x,4096)','invalid track'),
                        ('x < 64','x < 65','invalid track'),
                        ('x < 64','x < 63','empty'),
                        ('(tick/(1+track%2))%16','if track==63 && tick==383 { 16 } else { tick%16 }','advance')]:
        code.write_text(multi.replace(old,new))
        p=run(*args,ok=False)
        assert why in p.stderr and not target.exists(),p
    code.write_text(multi)
    run(*args)
    import struct
    raw=gzip.decompress(target.read_bytes())
    # Independently inspect every filtered address, key, ramp and clock.
    assert raw[:4]==b'QFP2' and struct.unpack_from('<I',raw,32)[0]==64
    pos=1072+1720*720
    for j in range(64):
        assert struct.unpack_from('<8I',raw,pos)==(0,3,1,16,1,5,1,j)
        assert struct.unpack_from('<IIH',raw,pos+32)==(2,1,0)
        assert struct.unpack_from('<II',raw,pos+42)==(0,400+(384 if j==63 else 0))
        assert struct.unpack_from('<16I',raw,pos+50)==tuple(0xff000000+j*256+i for i in range(16))
        assert struct.unpack_from('<384I',raw,pos+114)==tuple((i//(1+j%2))%16 for i in range(384))
        pos+=114+384*4
    assert raw[pos:]==bytes(384*4)
    print("64 independent Blood tracks and bad owner, key, missing lane and last phase passed")
