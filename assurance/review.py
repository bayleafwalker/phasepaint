"""One bounded review of a compiled native scene. No JS or window required."""
import argparse
import hashlib
import os
import shutil
import json
from pathlib import Path
import struct
import subprocess as sp
import sys
import tempfile
import zlib

W, H, PERIOD = 1720, 720, 384
blood, reference, scanner, default = sys.argv[1:5]
parser = argparse.ArgumentParser(prog="review")
parser.add_argument("scene", nargs="?", default=default)
parser.add_argument("--pack", type=Path, help="custom QFP gzip, no lighthouse or reference assumptions")
parser.add_argument("--out", type=Path)
parser.add_argument("--crop", type=int, nargs=4, metavar=("X", "Y", "W", "H"))
parser.add_argument("--baseline", type=Path, help="previous review directory")
parser.add_argument("--inject-fault", action="store_true")
args = parser.parse_args(sys.argv[5:])
os.environ.pop("PP_PACK_DIR",None)
if args.pack:
    if args.scene!="demo" or not args.pack.is_file() or args.pack.stat().st_size>35*1024*1024:
        parser.error("expected a local QFP gzip for the demo slot")
    custom=tempfile.TemporaryDirectory(prefix="paint-review-")
    target=Path(custom.name)/"demo.qfp.gz"
    shutil.copyfile(args.pack,target)
    os.environ["PP_PACK_DIR"]=custom.name
    sp.run([blood,"--check"],check=True)
if args.crop:
    x,y,w,h = args.crop
    if not (0 <= x < x+w <= W and 0 <= y < y+h <= H):
        parser.error("crop outside painting")
out = args.out or Path(tempfile.mkdtemp(prefix="phasepaint-"))
if args.out:
    out.mkdir(parents=True, exist_ok=False)
print(out.resolve(), flush=True)

def chunk(tag, data):
    return struct.pack(">I", len(data))+tag+data+struct.pack(">I", zlib.crc32(tag+data))

def png(name, width, height, rows, grey=False):
    data = b"".join(b"\0"+row for row in rows)
    if len(data) != height*(1+width*(1 if grey else 4)):
        raise ValueError("incomplete image")
    header = struct.pack(">IIBBBBB",width,height,8,0 if grey else 6,0,0,0)
    (out/name).write_bytes(b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",header)
        +chunk(b"IDAT",zlib.compress(data,2))+chunk(b"IEND",b""))

def stream(target, *flags):
    with sp.Popen([blood,"--stream",args.scene], stdout=sp.PIPE) as source:
        result = sp.run([target,*flags], stdin=source.stdout, cwd=out, stdout=sp.PIPE)
        source.stdout.close()
        status = source.wait()
    return result, status

scan, status = stream(scanner,"--report",*(["--inject-fault"] if args.inject_fault else []))
if status or scan.returncode not in (0,1):
    sys.exit("incomplete native stream")
report = json.loads(scan.stdout)
edge = report["edge"]
peak = (out/"peak.raw").read_bytes()
(out/"peak.raw").unlink()
png("movement.png",W,H,(peak[i:i+W] for i in range(0,len(peak),W)),True)
w,h = 320,160
x = max(0,min(W-w,edge["x"]-w//2))
y = max(0,min(H-h,edge["y"]-h//2))
if args.crop:
    x,y,w,h = args.crop
rect = [x,y,w,h]
# A fixed set gives comparable frames between revisions. Adaptive ticks
# highlight new extremes. Every cell comes from an independent seek.
ticks = [382,383,0,1,2,3]+[(edge["tick"]+i)%PERIOD for i in range(-2,4)]
ticks += [(report["peakTick"]+i)%PERIOD for i in range(-2,4)]
report.update(scene=args.scene,renderer=blood,reference=reference,crop=rect,
              ticks=ticks,hashes={},injected=args.inject_fault)
frames = {}
seek_errors = []
extra = set()
if not args.pack and args.scene == "demo":
    extra = {72,78,84,48,0}
    panes = {}
for t in sorted(set(ticks)|extra):
    data = sp.check_output([blood,"--dump",args.scene,str(t)])
    if len(data)!=W*H*4:
        sys.exit("incomplete seek")
    if zlib.crc32(data)!=report["frameCRC32"][t]:
        seek_errors.append(t)
    if t in extra:
        panes[t]=[data[4*(1720*95+x)+1] for x in (1447,1460,1475,1494)]
        if t not in ticks:
            continue
    report["hashes"][str(t)] = hashlib.sha256(data).hexdigest()
    if t==0:
        png("painting.png",W,H,(data[i:i+W*4] for i in range(0,len(data),W*4)))
    frames[t] = [data[i:i+w*4] for i in range((y*W+x)*4,((y+h)*W+x)*4,W*4)]
# Bound sheet size even when reviewing a full painting.
cols = min(6, max(1,2048//w))
while 6%cols:
    cols -= 1
for row,label in enumerate(["wrap","edge","peak"]):
    seq=ticks[row*6:row*6+6]
    png(label+".png",w*cols,h*(6//cols),
        (b"".join(frames[t][j] for t in seq[i:i+cols])
         for i in range(0,6,cols) for j in range(h)))
report["seekErrors"] = seek_errors
if not args.pack and args.scene=="demo":
    def sweep(samples):
        return max(samples[48])<110 and all(
            row[i]>200 and row[i]>max(row[:i]+row[i+1:])+8
            for i,row in enumerate(samples[t] for t in (72,78,84,0)))
    if sweep({t:panes[0] for t in extra}) or sweep(panes | {72:panes[0],0:panes[72]}):
        sys.exit("invalid lantern negative control")
    report["events"] = dict(sweep=sweep(panes),
        stillMullions=all(peak[95*W+x]==0 for x in (1453,1470,1488)))
    report["paneSamples"]=panes
else:
    report["events"] = {}
if args.pack:
    report.update(scene="custom",reference=None,packSHA256=hashlib.sha256(target.read_bytes()).hexdigest())
if args.baseline:
    old=json.loads((args.baseline/"report.json").read_text())
    if old["scene"]!=report["scene"] or not old["passed"]:
        parser.error("baseline must be a passing review of the same scene")
    report["baseline"] = dict(path=str(args.baseline.resolve()),
        activeDelta=report["active"]-old["active"],
        isolatedDelta=report["isolated"]-old["isolated"],
        edgeDelta=edge["length"]-old["edge"]["length"],
        changedTicks=[t for t,v in enumerate(report["frameCRC32"]) if v!=old["frameCRC32"][t]])
report.update(parity=None,motion=scan.returncode==0)
if not args.pack:
    comparison, status = stream(reference,"--compare",args.scene)
    report["parity"]=not(status or comparison.returncode)
report["passed"] = report["parity"] is not False and report["motion"] and not seek_errors and all(report["events"].values())
(out/"report.json").write_text(json.dumps(report,indent=2)+"\n")
print(json.dumps({k:v for k,v in report.items() if k not in ("rgbSteps","hashes","frameCRC32")}))
sys.exit(0 if report["passed"] else 1)
