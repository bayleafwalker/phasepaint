"""Generate all renditions of a single 120-second native scene trace."""
import sys, subprocess as sp, json, time
from pathlib import Path
out=Path(sys.argv[1]).resolve()
out.mkdir(exist_ok=True)
fast='--fast' in sys.argv
fps=12
here=Path(__file__).resolve().parent
score=sp.check_output(['node',here/'score.mjs',str(fps)])
assert len(score.splitlines())==120*fps
(out/'score.txt').write_bytes(score)
base=['ffmpeg','-nostdin','-v','error','-y']
t0=time.monotonic()
with (out/'score.txt').open('rb') as f,sp.Popen([here.parent/'spatial/night-mail','--sequence'],stdin=f,stdout=sp.PIPE) as producer:
    sp.run(base+['-f','rawvideo','-pix_fmt','rgba','-s','3440x1440','-r',str(fps),'-i','pipe:0',
                 '-filter_complex','[0:v]format=yuv420p,split=3[a][b][small];[small]scale=1720:720:flags=lanczos[c]',
                 '-map','[a]','-c:v','libx264','-preset','veryfast' if fast else 'medium','-threads','5','-crf','18' if fast else '24','-g','48','-keyint_min','48','-sc_threshold','0','-movflags','+faststart',out/'high.mp4',
                 '-map','[b]','-c:v','libsvtav1','-preset','10' if fast else '8','-svtav1-params','lp=8','-crf','27' if fast else '34','-g','48','-movflags','+faststart',out/'av1.mp4',
                 '-map','[c]','-c:v','libx264','-preset','veryfast' if fast else 'medium','-threads','3','-crf','20' if fast else '24','-g','48','-keyint_min','48','-sc_threshold','0',out/'low.mp4'],stdin=producer.stdout,check=True)
    if producer.wait():raise RuntimeError('Incomplete master')
for file in ['high.mp4','av1.mp4','low.mp4']:
    info=json.loads(sp.check_output(['ffprobe','-v','error','-show_streams','-of','json',out/file]))['streams']
    assert len(info)==1 and int(info[0]['nb_frames'])==1440 and float(info[0]['duration'])==120
sp.run(base+['-i','high.mp4','-i','low.mp4','-map','0:v','-map','1:v','-c','copy',
             '-f','hls','-hls_time','4','-hls_playlist_type','vod','-master_pl_name','master.m3u8',
             '-var_stream_map','v:0 v:1','-hls_segment_filename','v%v-%03d.ts','v%v.m3u8'],cwd=out,check=True)
print('Elapsed',time.monotonic()-t0)
for glob in ['high.mp4','av1.mp4','low.mp4','*.ts','*.m3u8']:
    print(glob,sum(p.stat().st_size for p in out.glob(glob)))
