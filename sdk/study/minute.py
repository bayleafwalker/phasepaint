"""Reproducible UHD controls from the two locally licensed PT01 prints."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess as sp
import time

ROOT = Path(__file__).resolve().parents[2]
FF = ['ffmpeg', '-nostdin', '-hide_banner', '-y', '-loglevel', 'error']
TAG = 'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709'
REFERENCE = ['-c:v','libx264','-threads','5','-preset','ultrafast','-qp','0']
PROFILES = {
    'h264': ('mp4', ['-c:v','libx264','-preset','medium','-threads','6'], [20,26]),
    'av1': ('mp4', ['-c:v','libsvtav1','-preset','8','-svtav1-params','lp=4'], [30,39]),
    'vp9': ('webm', ['-c:v','libvpx-vp9','-threads','6','-row-mt','1','-tile-columns','2',
                     '-deadline','good','-cpu-used','4','-b:v','0'], [28,37]),
}
N = 3600


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


def inspect(path,codec,*,packet_sizes=None):
    raw = json.loads(sp.check_output(['ffprobe','-v','error','-show_packets','-show_streams',
        '-show_entries','stream=codec_name,codec_type,width,height,pix_fmt,color_range,color_space,color_transfer,color_primaries:packet=pts_time,size',
        '-of','json',path]))
    streams = raw['streams']
    if len(streams)!=1 or any(streams[0].get(k)!=v for k,v in dict(codec_name=codec,codec_type='video',
        width=3840,height=2160,pix_fmt='yuv420p',color_range='tv',color_space='bt709',
        color_transfer='bt709',color_primaries='bt709').items()):
        raise ValueError(f'Unexpected streams {streams}')
    pts = sorted((float(p['pts_time']),int(p['size'])) for p in raw['packets'])
    if len(pts)!=N or any(abs(t-i/60)>.00051 for i,(t,_) in enumerate(pts)):
        raise ValueError(f'Expected {N} distinct 60 Hz samples, found {len(pts)}')
    if packet_sizes is not None:
        packet_sizes.extend(size for _,size in pts)
    return dict(bytes=path.stat().st_size,sha256=digest(path),
                packets={str(s):sum(size for t,size in pts if t<s) for s in [5,15,30,60]})


def encode(src, dst, name, codec, opts, master=None):
    target=dst/name
    log=target.with_suffix('.json')
    ident={'edition':digest(src/'edition.pt'),'tag':TAG,'options':opts,'version':sp.check_output(['ffmpeg','-version'],text=True).splitlines()[0],
           'source':digest(master if master else ROOT/'sdk/tiles/render')}
    if target.exists() and log.exists():
        saved=json.loads(log.read_text())
        if saved['inputs']==ident and saved['media']==inspect(target,codec):
            return target
    print('start',dst.name,name,flush=True)
    start=time.monotonic()
    tmp=target.with_name('pending-'+name)
    args=FF+['-threads','4','-filter_threads','4']
    finish=['-an','-pix_fmt','yuv420p','-g','240',*opts]
    if tmp.suffix=='.mp4':
        finish+=['-movflags','+faststart']
    if master is None:
        with sp.Popen([ROOT/'sdk/tiles/render',src,'0',str(N)],stdout=sp.PIPE) as ref:
            sp.run(args+['-f','rawvideo','-pix_fmt','rgba','-video_size','3840x2160','-framerate','60','-i','pipe:0',
                         '-vf','scale=out_color_matrix=bt709:out_range=tv:flags=bicubic,format=yuv420p,'+TAG,*finish,tmp],
                         stdin=ref.stdout,check=True)
            if ref.wait(): raise RuntimeError('Incomplete native render')
    else:
        sp.run(args+['-i',master,'-vf',TAG,*finish,tmp],check=True)
    result={'inputs':ident,'seconds':round(time.monotonic()-start,3),'media':inspect(tmp,codec)}
    tmp.replace(target)
    log.write_text(json.dumps(result,indent=2)+'\n')
    print('done',dst.name,name,result['seconds'],result['media']['bytes'],flush=True)
    return target


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('coverage',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--prints',nargs='+',choices=['coalglow','rainlight'],default=['coalglow','rainlight'])
    parser.add_argument('--codecs',nargs='*',choices=list(PROFILES),default=list(PROFILES))
    args=parser.parse_args()
    for name in args.prints:
        src=args.coverage/name
        dst=args.out/name
        dst.mkdir(parents=True,exist_ok=True)
        if not (dst/'CREDIT.txt').exists():
            (dst/'CREDIT.txt').write_bytes((src/'site/CREDIT.txt').read_bytes())
        encode(src,dst,'reference.mp4','h264',REFERENCE)
    for i in [0,1]:
        for codec in args.codecs:
            ext,options,levels=PROFILES[codec]
            crf=levels[i]
            for name in args.prints:
                dst=args.out/name
                encode(args.coverage/name,dst,f'{codec}-{crf}.{ext}',codec,[*options,'-crf',str(crf)],dst/'reference.mp4')


if __name__=='__main__':
    main()
