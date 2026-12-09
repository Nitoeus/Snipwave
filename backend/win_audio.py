"""Windows Ses Düzey Karıştırıcısı (WASAPI) oturum adlandırma ve ikon eşleme."""
import ctypes
import ctypes.wintypes as wt
import os
import shutil
import threading
import uuid

from backend.config import APP_NAME, DATA_DIR, log


def _make_guid(s):
    return (ctypes.c_ubyte * 16)(*uuid.UUID(s).bytes_le)


CLSID_MMDeviceEnumerator = _make_guid("{BCDE0395-E52F-467C-8E3D-C4579291692E}")
IID_IMMDeviceEnumerator = _make_guid("{A95664D2-9614-4F35-A746-DE8DB63617E6}")
IID_IAudioSessionManager2 = _make_guid("{77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F}")
IID_IAudioSessionControl2 = _make_guid("{BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D}")

TH32CS_SNAPPROCESS = 0x00000002
INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value


class PROCESSENTRY32W(ctypes.Structure):
    _fields_ = [
        ("dwSize", wt.DWORD),
        ("cntUsage", wt.DWORD),
        ("th32ProcessID", wt.DWORD),
        ("th32DefaultHeapID", ctypes.c_void_p),
        ("th32ModuleID", wt.DWORD),
        ("cntThreads", wt.DWORD),
        ("th32ParentProcessID", wt.DWORD),
        ("pcPriClassBase", ctypes.c_long),
        ("dwFlags", wt.DWORD),
        ("szExeFile", wt.WCHAR * 260),
    ]


def descendant_pids(root_pid=None):
    """root_pid ve tüm alt süreçlerinin (ör. WebView2 ses süreci) PID kümesini döner."""
    root_pid = int(root_pid or os.getpid())
    if os.name != "nt":
        return {root_pid}
    k32 = ctypes.windll.kernel32
    k32.CreateToolhelp32Snapshot.restype = wt.HANDLE
    k32.CreateToolhelp32Snapshot.argtypes = [wt.DWORD, wt.DWORD]
    k32.Process32FirstW.argtypes = [wt.HANDLE, ctypes.POINTER(PROCESSENTRY32W)]
    k32.Process32NextW.argtypes = [wt.HANDLE, ctypes.POINTER(PROCESSENTRY32W)]
    k32.CloseHandle.argtypes = [wt.HANDLE]

    snap = k32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
    if not snap or snap == INVALID_HANDLE_VALUE:
        return {root_pid}
    children = {}
    try:
        pe = PROCESSENTRY32W()
        pe.dwSize = ctypes.sizeof(PROCESSENTRY32W)
        ok = k32.Process32FirstW(snap, ctypes.byref(pe))
        while ok:
            children.setdefault(pe.th32ParentProcessID, []).append(pe.th32ProcessID)
            ok = k32.Process32NextW(snap, ctypes.byref(pe))
    finally:
        k32.CloseHandle(snap)

    out = {root_pid}
    stack = [root_pid]
    while stack:
        cur = stack.pop()
        for ch in children.get(cur, ()):
            if ch not in out:
                out.add(ch)
                stack.append(ch)
    return out


def ensure_persistent_icon(src_icon):
    """PyInstaller geçici klasörü silinse bile Windows'un okuyabileceği kalıcı ikon yolu döner."""
    dst = os.path.join(DATA_DIR, "snipwave.ico")
    try:
        if src_icon and os.path.isfile(src_icon):
            if not os.path.isfile(dst) or os.path.getsize(dst) != os.path.getsize(src_icon):
                shutil.copy2(src_icon, dst)
            return dst
    except OSError:
        pass
    return src_icon if src_icon and os.path.isfile(src_icon) else None


def _vcall(ptr, idx, restype, *argtypes):
    vtbl = ctypes.cast(ptr, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0]
    fn = ctypes.WINFUNCTYPE(restype, ctypes.c_void_p, *argtypes)(vtbl[idx])
    return lambda *args: fn(ptr, *args)


def _release(ptr):
    if ptr and ptr.value:
        try:
            _vcall(ptr, 2, wt.ULONG)()
        except Exception:
            pass


def brand_audio_sessions(root_pid=None, display_name=APP_NAME, icon_path=None):
    """Snipwave ve alt WebView2 süreçlerinin WASAPI ses oturumlarını 'Snipwave' olarak adlandırır."""
    if os.name != "nt":
        return 0
    ole32 = ctypes.windll.ole32
    ole32.CoInitializeEx(None, 0)  # COINIT_MULTITHREADED
    pids = descendant_pids(root_pid)
    branded = 0
    enum_ptr = ctypes.c_void_p()
    dev_ptr = ctypes.c_void_p()
    mgr_ptr = ctypes.c_void_p()
    senum_ptr = ctypes.c_void_p()
    try:
        hr = ole32.CoCreateInstance(
            CLSID_MMDeviceEnumerator, None, 23, IID_IMMDeviceEnumerator, ctypes.byref(enum_ptr)
        )
        if hr < 0 or not enum_ptr.value:
            return 0
        # GetDefaultAudioEndpoint(eRender=0, eMultimedia=1)
        hr = _vcall(enum_ptr, 4, ctypes.c_long, ctypes.c_int, ctypes.c_int, ctypes.POINTER(ctypes.c_void_p))(
            0, 1, ctypes.byref(dev_ptr)
        )
        if hr < 0 or not dev_ptr.value:
            return 0
        # Activate(IID_IAudioSessionManager2)
        hr = _vcall(
            dev_ptr, 3, ctypes.c_long, ctypes.c_void_p, wt.DWORD, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)
        )(IID_IAudioSessionManager2, 23, None, ctypes.byref(mgr_ptr))
        if hr < 0 or not mgr_ptr.value:
            return 0
        # GetSessionEnumerator
        hr = _vcall(mgr_ptr, 5, ctypes.c_long, ctypes.POINTER(ctypes.c_void_p))(ctypes.byref(senum_ptr))
        if hr < 0 or not senum_ptr.value:
            return 0
        cnt = ctypes.c_int(0)
        _vcall(senum_ptr, 3, ctypes.c_long, ctypes.POINTER(ctypes.c_int))(ctypes.byref(cnt))
        for i in range(cnt.value):
            ctl = ctypes.c_void_p()
            ctl2 = ctypes.c_void_p()
            try:
                hr = _vcall(senum_ptr, 4, ctypes.c_long, ctypes.c_int, ctypes.POINTER(ctypes.c_void_p))(
                    i, ctypes.byref(ctl)
                )
                if hr < 0 or not ctl.value:
                    continue
                hr = _vcall(ctl, 0, ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p))(
                    IID_IAudioSessionControl2, ctypes.byref(ctl2)
                )
                if hr < 0 or not ctl2.value:
                    continue
                pid = wt.DWORD(0)
                _vcall(ctl2, 14, ctypes.c_long, ctypes.POINTER(wt.DWORD))(ctypes.byref(pid))
                if pid.value in pids:
                    # SetDisplayName (vtable 5)
                    _vcall(ctl2, 5, ctypes.c_long, ctypes.c_wchar_p, ctypes.c_void_p)(display_name, None)
                    # SetIconPath (vtable 7)
                    if icon_path and os.path.isfile(icon_path):
                        _vcall(ctl2, 7, ctypes.c_long, ctypes.c_wchar_p, ctypes.c_void_p)(icon_path, None)
                    branded += 1
            finally:
                _release(ctl2)
                _release(ctl)
    except Exception as ex:
        log("win_audio hata:", ex)
    finally:
        _release(senum_ptr)
        _release(mgr_ptr)
        _release(dev_ptr)
        _release(enum_ptr)
        try:
            ole32.CoUninitialize()
        except Exception:
            pass
    return branded


def start_audio_session_brander(icon_path=None, stop_event=None):
    """Arka planda Snipwave'in Windows Ses Düzey Karıştırıcısı adını ve ikonunu güncel tutar."""
    if os.name != "nt":
        return None
    stop_event = stop_event or threading.Event()
    ico = ensure_persistent_icon(icon_path)
    root_pid = os.getpid()

    def _loop():
        ticks = 0
        while not stop_event.is_set():
            try:
                brand_audio_sessions(root_pid=root_pid, display_name=APP_NAME, icon_path=ico)
            except Exception:
                pass
            ticks += 1
            wait_s = 1.2 if ticks < 10 else 4.0
            stop_event.wait(wait_s)

    t = threading.Thread(target=_loop, daemon=True)
    t.start()
    return stop_event
