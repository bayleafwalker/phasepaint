"""One cumulative GPU-board reading beside the Wayland monotonic clock."""
import ctypes as c
import json
import os
import time

nv = c.CDLL(os.getenv("PP_NVML", "libnvidia-ml.so.1"))
device = c.c_void_p()
energy = c.c_ulonglong()
name = c.create_string_buffer(128)

def check(status):
    if status:
        raise RuntimeError(f"NVML status {status}")

check(nv.nvmlInit_v2())
check(nv.nvmlDeviceGetHandleByIndex_v2(0, c.byref(device)))
check(nv.nvmlDeviceGetName(device, name, len(name)))
check(nv.nvmlDeviceGetTotalEnergyConsumption(device, c.byref(energy)))
print(json.dumps(dict(ms=time.monotonic_ns()/1e6, mJ=energy.value, device=name.value.decode())))
check(nv.nvmlShutdown())
