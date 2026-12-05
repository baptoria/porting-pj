# Sum private committed bytes for the isolated Chrome processes listed by CDP.
import ctypes as c, sys
from ctypes import wintypes as w
class Counters(c.Structure):
    _fields_=[('cb',w.DWORD),('faults',w.DWORD)]+[(name,c.c_size_t) for name in
        ('peakws','ws','peakpaged','paged','peaknp','np','pagefile','peakpagefile','private')]
kernel=c.windll.kernel32
kernel.OpenProcess.restype=w.HANDLE
kernel.CloseHandle.argtypes=[w.HANDLE]
info=c.windll.psapi.GetProcessMemoryInfo
info.argtypes=[w.HANDLE,c.POINTER(Counters),w.DWORD]
total=0
for arg in sys.argv[1:]:
    h=kernel.OpenProcess(0x410,False,int(arg))
    if not h:
        if kernel.GetLastError()==87: continue  # Exited between CDP and this sample.
        raise OSError("trial process access "+str(kernel.GetLastError()))
    try:
        ctr=Counters();ctr.cb=c.sizeof(ctr)
        if not info(h,c.byref(ctr),ctr.cb): raise OSError("process counters unavailable")
        total+=ctr.private
    finally:kernel.CloseHandle(h)
print(total)
