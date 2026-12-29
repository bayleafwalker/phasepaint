"""Public CLI regression checks. Pass the built paint executable."""
import gzip, json, os, subprocess as sp, sys, tempfile
from pathlib import Path
from PIL import Image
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
    # Studio region labels reach Blood as a fifth key argument. Zero is
    # unlabelled; each reviewed region may choose its own output lane.
    import struct
    labels=d/'regions.png'
    image=Image.new('I;16',(1720,720))
    image.putpixel((10,20),1)
    image.putpixel((11,20),2)
    image.save(labels)
    regional=d/'regional.blood'
    regional.write_text("""priv fn region_key(x: u32, y: u32, rgba: u32, selected: bool, region_id: u32) -> u32 {
    if !selected || region_id == 0 { return STILL }
    lane(region_id-1, (rgba & 255)/16*16)
}
priv fn shade(track: u32, bank: u32, phase: u32) -> u32 { track*256+phase }
priv fn advance(track: u32, tick: u32) -> u32 { tick%16 }
""")
    regional_pack=d/'regional.gz'
    run('build',regional,root/'demo.png','--regions',labels,'--tracks','2','--out',regional_pack)
    raw=gzip.decompress(regional_pack.read_bytes())
    pos=1072+1720*720
    found=[]
    for _ in range(2):
        n,width,banks=struct.unpack_from('<III',raw,pos+8)
        offsets=struct.unpack_from('<I',raw,pos+28)
        found.append((n,offsets[0]))
        pos+=44+6*n+4*(width*banks+384)
    assert found==[(1,20*1720+10),(1,20*1720+11)],found
    malformed=d/'malformed-regions.png'
    Image.new('L',(1720,720),1).save(malformed)
    rejected=d/'must-not-exist.gz'
    failed=run('build',regional,root/'demo.png','--regions',malformed,'--tracks','2','--out',rejected,ok=False)
    assert '16-bit integer PNG' in failed.stderr and not rejected.exists(),failed
    unassigned_region=d/'unassigned-region.png'
    image=Image.new('I;16',(1720,720))
    image.putpixel((12,20),3)
    image.save(unassigned_region)
    rejected=d/'invalid-lane.gz'
    failed=run('build',regional,root/'demo.png','--regions',unassigned_region,'--tracks','2','--out',rejected,ok=False)
    assert 'invalid track or key' in failed.stderr and not rejected.exists(),failed
    print("Studio uint16 region labels route separate pixels to authored Blood lanes; malformed maps fail closed")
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
