"""Frame-aligned comparison after identical 4:2:0 conversion. No source movie on disk."""
import subprocess as sp,sys,json
from pathlib import Path
out=Path(sys.argv[1]).resolve()
exe=Path(__file__).resolve().parents[1]/'spatial/night-mail'
with (out/'score.txt').open('rb') as f,sp.Popen([exe,'--sequence'],stdin=f,stdout=sp.PIPE) as producer:
    graph='[0:v]format=yuv420p,split=2[a][b];[1:v][a]ssim=stats_file=h264.ssim[h];[2:v][b]ssim=stats_file=av1.ssim[v]'
    sp.run(['ffmpeg','-nostdin','-v','error','-f','rawvideo','-pix_fmt','rgba','-s','3440x1440','-r','12','-i','pipe:0',
            '-i','high.mp4','-i','av1.mp4','-filter_complex',graph,'-map','[h]','-map','[v]','-f','null','-'],
           cwd=out,stdin=producer.stdout,check=True)
    if producer.wait():raise RuntimeError('Missing reference frames')
report={}
for key,file in [('h264','high.mp4'),('av1','av1.mp4')]:
    scores=[float(row.split('All:')[1].split()[0]) for row in (out/(key+'.ssim')).read_text().splitlines()]
    assert len(scores)==1440
    data=json.loads(sp.check_output(['ffprobe','-v','error','-show_packets','-show_entries','packet=pts_time,size','-of','json',out/file]))
    report[key]=dict(bytes=(out/file).stat().st_size,ssim=sum(scores)/len(scores),worst=min(scores),
        worst_frame=scores.index(min(scores)),encoded_packet_bytes={s:sum(int(p['size']) for p in data['packets'] if float(p['pts_time'])<s) for s in [5,15,30,120]})
for variant in [0,1]:
    sizes=[p.stat().st_size for p in sorted(out.glob(f'v{variant}-*.ts'))]
    assert len(sizes)==30
    report['hls'+str(variant)]={'segment_bytes':{s:sum(sizes[:(s+3)//4]) for s in [5,15,30,120]}}
print(json.dumps(report,indent=2))
