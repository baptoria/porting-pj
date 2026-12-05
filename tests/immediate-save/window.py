# Accept a isolated Chrome process ID on stdin. This helper is ready
# before the guest writes, so interpreter startup is outside the timing window.
import ctypes as c, sys
from ctypes import wintypes as w
u=c.windll.user32
enum=c.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
def window(pid_text):
    hits=[]
    @enum
    def visit(handle,_):
        buf=c.create_unicode_buffer(512)
        u.GetClassNameW(handle,buf,len(buf))
        pid=w.DWORD();u.GetWindowThreadProcessId(handle,c.byref(pid))
        if u.IsWindowVisible(handle) and pid.value==int(pid_text) and buf.value=="Chrome_WidgetWin_1": hits.append(handle)
        return True
    u.EnumWindows(visit,0)
    if len(hits)!=1: raise RuntimeError("trial window count "+str(len(hits)))
    return hits[0]
import tkinter as tk
app=tk.Tk();app.title("ED4 synthetic foreground");app.withdraw()
print("ready",flush=True)
for line in sys.stdin:
    action,pid_text=line.strip().split(" ",1)
    try:
        win=window(pid_text)
        if action=="close": assert u.PostMessageW(win,0x10,0,0)
        else:
            app.deiconify();app.attributes("-topmost",True);app.update()
            target=app.winfo_id();target=u.GetAncestor(target,2)
            own=c.windll.kernel32.GetCurrentThreadId()
            active=u.GetWindowThreadProcessId(u.GetForegroundWindow(),None)
            linked=own!=active and u.AttachThreadInput(own,active,True)
            try: u.SetForegroundWindow(target)
            finally:
                if linked: u.AttachThreadInput(own,active,False)
            assert u.GetForegroundWindow()==target
        print("ok",flush=True)
        if action=="app":
            app.after(500,app.quit);app.mainloop();app.withdraw();app.update()
    except Exception as error: print("error "+str(error),flush=True)
