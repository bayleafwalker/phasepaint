"""One board only, no scanout. Compare EGL draws to decoded GPU surfaces."""
import ctypes as c
from pathlib import Path
import subprocess as sp
import sys,time,json,resource
out=Path(sys.argv[1])
root=Path(__file__).resolve().parents[2]
nv=c.CDLL('/run/opengl-driver/lib/libnvidia-ml.so.1')
def check(status):
    if status:raise RuntimeError('NVML status '+str(status))
check(nv.nvmlInit_v2())
count=c.c_uint()
check(nv.nvmlDeviceGetCount_v2(c.byref(count)))
assert count.value==1
dev=c.c_void_p()
check(nv.nvmlDeviceGetHandleByIndex_v2(0,c.byref(dev)))
def energy():
    n=c.c_ulonglong()
    check(nv.nvmlDeviceGetTotalEnergyConsumption(dev,c.byref(n)))
    return n.value/1000
def cpu():
    u=resource.getrusage(resource.RUSAGE_CHILDREN)
    return u.ru_utime+u.ru_stime
def block(mode):
    # Reopen each workload and exclude the first two seconds from energy.
    lines=(out/'score.txt').read_bytes().splitlines()[:96]
    start_cpu=cpu()
    if mode=='phase':
        p=sp.Popen([root/'sdk/spatial/night-mail','--sync'],stdin=sp.PIPE,stdout=sp.PIPE)
    elif mode!='idle':
        clip,decoder=('high.mp4','h264_cuvid') if mode=='h264' else ('av1.mp4','av1_cuvid')
        p=sp.Popen(['ffmpeg','-nostdin','-v','error','-readrate','1','-readrate_initial_burst','0',
            '-hwaccel','cuda','-hwaccel_output_format','cuda','-c:v',decoder,'-i',out/clip,
            '-frames:v','96','-progress','pipe:1','-f','null','-'],stdout=sp.PIPE)
    start=time.monotonic()
    for i,line in enumerate(lines):
        time.sleep(max(0,start+i/12-time.monotonic()))
        if i==24:a=energy();mark=time.monotonic()
        if mode=='phase':
            p.stdin.write(line+b'\n')
            p.stdin.flush()
            assert p.stdout.read(1)==b'\1'
        elif mode!='idle' and i<84:
            assert p.poll() is None,'decoder stopped early'
    joules=energy()-a
    dt=time.monotonic()-mark
    if mode=='phase':
        p.stdin.close()
        assert p.wait(timeout=5)==0
    elif mode!='idle':
        log=p.communicate(timeout=6)[0]
        assert p.returncode==0 and b'frame=96\n' in log,log[-300:]
    assert 5.7<dt<6.2 and joules>0
    print(json.dumps(dict(mode=mode,board_W=round(joules/dt,2),seconds=round(dt,3),child_cpu=round(cpu()-start_cpu,3))),flush=True)
try:
    for order in [('idle','phase','av1','h264'),('h264','av1','phase','idle')]:
        for mode in order:block(mode)
finally:check(nv.nvmlShutdown())
