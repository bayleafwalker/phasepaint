"""Read one device's cumulative energy counter. All times are CLOCK_MONOTONIC."""
import ctypes as c
import json
from pathlib import Path
import time
import sys

lib = Path('/run/opengl-driver/lib/libnvidia-ml.so.1')
nv = c.CDLL(str(lib) if lib.exists() else 'libnvidia-ml.so.1')


def read(name, *args):
    status = getattr(nv, 'nvml' + name)(*args)
    if status:
        raise RuntimeError(f'{name} failed with NVML status {status}')


read('Init_v2')
try:
    count = c.c_uint()
    read('DeviceGetCount_v2', c.byref(count))
    if count.value != 1:
        raise RuntimeError('Need one unambiguous NVIDIA adapter')
    device = c.c_void_p()
    read('DeviceGetHandleByIndex_v2', 0, c.byref(device))
    name, version = c.create_string_buffer(128), c.create_string_buffer(128)
    read('DeviceGetName', device, name, len(name))
    read('SystemGetDriverVersion', version, len(version))
    print(json.dumps(dict(device=name.value.decode(), driver=version.value.decode())), flush=True)
    total = c.c_ulonglong()
    activity = '--activity' in sys.argv
    utilization = (c.c_uint * 2)()
    decoder, period = c.c_uint(), c.c_uint()
    while True:
        start = time.monotonic_ns()
        read('DeviceGetTotalEnergyConsumption', device, c.byref(total))
        stop = time.monotonic_ns()
        row = [start, stop, total.value]
        if activity:
            read('DeviceGetUtilizationRates', device, c.byref(utilization))
            read('DeviceGetDecoderUtilization', device, c.byref(decoder), c.byref(period))
            row.extend([*utilization, decoder.value])
        print(json.dumps(row), flush=True)
        time.sleep(.01)
finally:
    nv.nvmlShutdown()
