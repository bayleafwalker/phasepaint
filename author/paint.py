"""Compile a trusted, pure Blood score against a PNG. Paths are caller-relative."""
from pathlib import Path
import argparse, gzip, json, os, re, shutil, subprocess as sp, tempfile, time
from array import array
import sys
from PIL import Image
import album

ROOT=Path(__file__).parent
PLAYER=os.environ["PAINT_PLAYER"]
GRID=(1720,720)

def load_png(path,mask=False):
    with Image.open(path,formats=["PNG"]) as im:
        if im.size!=GRID:
            raise ValueError(f"{path} expected {GRID}, got {im.size}")
        if mask:
            return im.convert("L").point(lambda x: 255 if x>=128 else 0).convert("I").tobytes()
        rgba=im.convert("RGBA")
        if rgba.getextrema()[3]!=(255,255):
            raise ValueError("plate needs an opaque background")
        return rgba.tobytes()

def load_regions(path):
    """Load a studio uint16 region-label PNG as a little-endian u32 plane."""
    with Image.open(path,formats=["PNG"]) as im:
        if im.size!=GRID:
            raise ValueError(f"{path} expected {GRID}, got {im.size}")
        if im.mode not in ("I;16", "I;16B", "I"):
            raise ValueError("region map must be a 16-bit integer PNG")
        values=array("i")
        values.frombytes(im.convert("I").tobytes())
        if min(values)<0 or max(values)>65535:
            raise ValueError("region labels must be in 0..65535")
        values=array("I",values)
        if values.itemsize!=4:
            raise ValueError("platform needs 32-bit unsigned integers")
        if sys.byteorder!="little":
            values.byteswap()
        return values.tobytes()

def compile_score(a,d):
    for f in ["io.c","package.blood"]:
        shutil.copyfile(ROOT/f,d/f)
    (d/"src").mkdir()
    host=(ROOT/"host.blood").read_text()
    if a.regions:
        call="region_key((i%1720).to_u32(), (i/1720).to_u32(), source[i], source[i+AREA] != 0, source[i+2*AREA])"
    else:
        call="key((i%1720).to_u32(), (i/1720).to_u32(), source[i], source[i+AREA] != 0)"
    host=host.replace("__KEY_CALL__",call)
    host+=f"priv const TRACKS: u32 = {a.tracks or 1}\n"
    if a.tracks is None:
        host+="""priv fn shade(track: u32, bank: u32, phase: u32) -> u32 { ink(bank,phase) }
priv fn advance(track: u32, tick: u32) -> u32 { step(tick) }
"""
    (d/"src/paint.blood").write_text(host+a.score.read_text()+"\n")
    start=time.monotonic()
    p=sp.run(["blood","--json","check","paint"],cwd=d,capture_output=True,text=True,timeout=30)
    info=json.loads(p.stdout or p.stderr)
    diagnostics=[]
    for msg in info["diagnostics"]:
        pos=re.search(r'src/paint.blood:(\d+):(\d+)',msg)
        line=int(pos[1])-host.count("\n") if pos else 0
        hint=""
        if "invalid_operator" in msg and "!" in msg:
            hint="Use typed masks such as 0xfffffff0u32 for integer bits."
        elif "no method" in msg and "to_u64" in msg:
            hint="Slice indices are already u64. Convert only narrower values."
        diagnostics.append(dict(file=str(a.score) if line>0 else "host.blood",line=line if line>0 else None,
            column=int(pos[2]) if pos else None,message=msg,hint=hint))
    ok=info["ok"] and not p.returncode
    print(json.dumps(dict(ok=ok,stage=info["stage"],ms=round(1000*(time.monotonic()-start),1),
        diagnostics=diagnostics)),flush=True)
    if not ok:
        raise SystemExit(1)
    if a.action=="check":
        return
    if a.out.exists():
        raise ValueError(f"{a.out} already exists")
    plate=load_png(a.plate)
    mask=load_png(a.mask,True) if a.mask else b"\x01\0\0\0"*(1720*720)
    regions=load_regions(a.regions) if a.regions else b"\0\0\0\0"*(1720*720)
    sp.run(["blood","build","--release","-o","score"],cwd=d,check=True,timeout=90)
    result=sp.run([d/"score"],cwd=d,input=plate+mask+regions,stdout=sp.PIPE,timeout=20)
    if result.returncode:
        raise ValueError({3:"invalid track or key (expected 0..4095 or STILL)",4:"at least one track is empty",
                          5:"step or advance must be 0..15"}.get(result.returncode,"score failed"))
    payload=gzip.compress(album.compact(result.stdout),compresslevel=9,mtime=0)
    # Verify a load and independent seeks before publishing the pack.
    preview(d,payload,["--check"])
    with a.out.open("xb") as f:
        f.write(payload)
    print(json.dumps(dict(pack=str(a.out),bytes=len(payload),elapsed=round(time.monotonic()-start,3))))

def preview(d,payload,args):
    (d/"demo.qfp.gz").write_bytes(payload)
    sp.run([PLAYER,*args],env={**os.environ,"PP_PACK_DIR":str(d)},check=True)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="action",required=True)
    for name in ["check","build"]:
        q=sub.add_parser(name)
        q.add_argument("score",type=Path)
        q.add_argument("--tracks",type=int,choices=range(1,65),metavar="1..64",
                       help="use the multi-track shade and advance callbacks")
        q.add_argument("--regions",type=Path,
                       help="studio uint16 region_labels.png; score must define region_key(..., region_id)")
        if name=="build":
            q.add_argument("plate",type=Path)
            q.add_argument("--mask",type=Path)
            q.add_argument("--out",type=Path,required=True)
    q=sub.add_parser("bundle")
    q.add_argument("out",type=Path)
    q.add_argument("packs",nargs="+",type=Path)
    for name in ["play","export","verify"]:
        q=sub.add_parser(name)
        q.add_argument("source",type=Path)
        q.add_argument("--index",type=int,default=0)
        if name=="export":
            q.add_argument("out",type=Path)
    a=parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="paint-") as tmp:
        d=Path(tmp)
        if a.action in ("build","check"):
            compile_score(a,d)
        elif a.action=="bundle":
            album.write(a.out,a.packs)
        else:
            pack=album.read(a.source,a.index)
            if a.action=="export":
                preview(d,pack,["--check"])
                with a.out.open("xb") as f:
                    f.write(pack)
            else:
                preview(d,pack,["--check"] if a.action=="verify" else [])

if __name__=="__main__":
    try:
        main()
    except (OSError,ValueError,sp.SubprocessError) as error:
        raise SystemExit(str(error))
