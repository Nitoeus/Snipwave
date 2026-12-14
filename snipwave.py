"""Snipwave v2 — masaüstü uygulaması.

app.py'deki yerel sunucuyu başlatır ve arayüzü Windows'un WebView2 motoruyla
kendi penceresinde açar. Komut satırından veya "Birlikte Aç" / exe üzerine
sürükle-bırak ile verilen medya ya da .snipwave proje dosyalarını açar.
"""
import ctypes
import json
import os
import sys
import threading
import time
import urllib.request

import webview
from webview.dom import DOMEventHandler

import app
from backend.win_audio import start_audio_session_brander

TITLE = "Snipwave"
EXTS = "*.mp4;*.mov;*.mkv;*.webm;*.avi;*.m4v;*.ts;*.mts;*.m2ts;*.flv;*.wmv;*.3gp;*.mp3;*.wav;*.m4a;*.aac;*.ogg;*.flac;*.opus"
TEXT = {
    "tr": {
        "media": "Video ve ses", "all": "Tüm dosyalar", "file": "dosyası",
        "proj": "Snipwave projesi", "img": "Görseller", "sub": "Altyazılar",
        "close": "Dışa aktarma devam ediyor. Kapatırsan iptal edilecek.\nYine de kapatılsın mı?",
        "fail": "Snipwave başlatılamadı",
    },
    "en": {
        "media": "Video and audio", "all": "All files", "file": "file",
        "proj": "Snipwave project", "img": "Images", "sub": "Subtitles",
        "close": "An export is still running. Closing will cancel it.\nClose anyway?",
        "fail": "Snipwave could not start",
    },
}


def tx(key):
    return TEXT[app.DESKTOP.get("lang") or app.SYS_LANG].get(key, key)


_MUTEX = None


def _find_snipwave_window():
    u32 = ctypes.windll.user32
    found = []
    EnumWindowsProc = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
    title_buf = ctypes.create_unicode_buffer(256)
    cls_buf = ctypes.create_unicode_buffer(256)

    def cb(hwnd, _):
        if u32.IsWindowVisible(hwnd):
            u32.GetWindowTextW(hwnd, title_buf, 256)
            if title_buf.value == TITLE:
                u32.GetClassNameW(hwnd, cls_buf, 256)
                if cls_buf.value not in ("CabinetWClass", "ExploreWClass"):
                    found.append(hwnd)
                    return False
        return True

    u32.EnumWindows(EnumWindowsProc(cb), 0)
    return found[0] if found else None


def single_instance():
    """Snipwave zaten açıksa yeni pencere açma, mevcut olanı öne getir."""
    global _MUTEX
    if os.name != "nt":
        return True
    k32, u32 = ctypes.windll.kernel32, ctypes.windll.user32
    _MUTEX = k32.CreateMutexW(None, False, "Local\\SnipwaveSingleInstance")
    if k32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
        hwnd = _find_snipwave_window()
        if hwnd:
            u32.ShowWindow(hwnd, 9)  # SW_RESTORE
            u32.SetForegroundWindow(hwnd)
        return False
    return True


def forward_paths_to_running(paths):
    """İkinci örnek komut satırı dosyası aldıysa çalışan örneğe iletir."""
    if not paths or not os.path.isfile(app.INSTANCE_FILE):
        return
    try:
        with open(app.INSTANCE_FILE, encoding="utf-8") as f:
            info = json.load(f)
        req = urllib.request.Request(
            f"http://127.0.0.1:{info['port']}/api/open_external",
            data=json.dumps({"paths": paths}).encode("utf-8"),
            headers={"Content-Type": "application/json", "X-Token": info["token"]},
            method="POST",
        )
        urllib.request.urlopen(req, timeout=3).read()
    except Exception:
        pass


def message(text):
    if os.name == "nt":
        ctypes.windll.user32.MessageBoxW(None, text, TITLE, 0x10)
    else:
        print(text)


def main():
    cli_paths = [os.path.abspath(a) for a in sys.argv[1:] if a and not a.startswith("-") and os.path.exists(a)]
    if not single_instance():
        forward_paths_to_running(cli_paths)
        return
    if cli_paths:
        with app.PENDING_LOCK:
            app.PENDING_PATHS.extend(cli_paths)
    if os.name == "nt":
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("Snipwave.App")
        except Exception:
            pass
        # WebView2'nin açılışta sessiz ses oturumu açabilmesi (Ses Düzey Karıştırıcısı'nda hemen görünmesi) için
        cur_args = os.environ.get("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "")
        if "--autoplay-policy=no-user-gesture-required" not in cur_args:
            os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = (cur_args + " --autoplay-policy=no-user-gesture-required").strip()
    try:
        server, url = app.start_server()
    except Exception as ex:
        message(f"{tx('fail')}:\n{ex}")
        return
    app.DESKTOP["on"] = True
    threading.Thread(target=server.serve_forever, daemon=True).start()

    win = webview.create_window(TITLE, url + "?desktop=1", width=1560, height=960, min_size=(1100, 680),
                                background_color="#08090c", text_select=True)

    def dialog(kind=None, dir=None, name=None, ext=None, title=None, **_):
        d = dir if dir and os.path.isdir(dir) else ""
        if kind == "open":
            return win.create_file_dialog(webview.FileDialog.OPEN, directory=d, allow_multiple=True,
                                          file_types=(f"{tx('media')} ({EXTS})", f"{tx('all')} (*.*)"))
        if kind == "dir":
            return win.create_file_dialog(webview.FileDialog.FOLDER, directory=d)
        if kind == "open_project":
            return win.create_file_dialog(webview.FileDialog.OPEN, directory=d, allow_multiple=False,
                                          file_types=(f"{tx('proj')} (*.snipwave)", f"{tx('all')} (*.*)"))
        if kind == "save_project":
            return win.create_file_dialog(webview.FileDialog.SAVE, directory=d, save_filename=name or "proje.snipwave",
                                          file_types=(f"{tx('proj')} (*.snipwave)", f"{tx('all')} (*.*)"))
        if kind == "open_image":
            return win.create_file_dialog(webview.FileDialog.OPEN, directory=d, allow_multiple=False,
                                          file_types=(f"{tx('img')} (*.png;*.jpg;*.jpeg;*.webp;*.bmp)", f"{tx('all')} (*.*)"))
        if kind == "open_sub":
            return win.create_file_dialog(webview.FileDialog.OPEN, directory=d, allow_multiple=False,
                                          file_types=(f"{tx('sub')} (*.srt;*.ass;*.vtt)", f"{tx('all')} (*.*)"))
        ext = ext or ".mp4"
        return win.create_file_dialog(webview.FileDialog.SAVE, directory=d, save_filename=name or ("clip" + ext),
                                      file_types=(f"{ext[1:].upper()} {tx('file')} (*{ext})", f"{tx('all')} (*.*)"))
    app.DESKTOP["dialog"] = dialog
    app.DESKTOP["on_open_paths"] = lambda paths: win.evaluate_js(
        f"window.desktopDrop && window.desktopDrop({json.dumps(paths)})"
    )

    def on_drop(e):
        files = (e.get("dataTransfer") or {}).get("files") or []
        paths = [f.get("pywebviewFullPath") for f in files if isinstance(f, dict) and f.get("pywebviewFullPath")]
        if paths:
            win.evaluate_js(f"window.desktopDrop && window.desktopDrop({json.dumps(paths)})")

    def bind(w):
        w.dom.document.events.drop += DOMEventHandler(on_drop, True, False)

    force_close = {"on": False}

    def do_force_close():
        force_close["on"] = True
        def _destroy():
            time.sleep(0.05)
            try:
                win.destroy()
            except Exception:
                pass
        threading.Thread(target=_destroy, daemon=True).start()

    app.DESKTOP["force_close"] = do_force_close

    def on_closing():
        app.log("pencere kapanıyor")
        if force_close["on"]:
            return True
        active_direct = any(j.kind == "export" and j.state == "running" for j in app.list_jobs())
        active_queue = any(it.get("state") in ("running", "queued") for it in app.EXPORT_QUEUE.list())
        if active_direct or active_queue:
            def _ask_in_ui():
                try:
                    win.evaluate_js("window.showCloseExportModal && window.showCloseExportModal()")
                except Exception:
                    pass
            threading.Thread(target=_ask_in_ui, daemon=True).start()
            return False
        return True
    win.events.closing += on_closing

    icon = os.path.join(app.APP_DIR, "assets", "snipwave.ico")
    audio_stop = start_audio_session_brander(icon_path=icon)
    try:
        webview.start(bind, win, gui="edgechromium", private_mode=False,
                      storage_path=os.path.join(app.DATA_DIR, "webview"), icon=icon if os.path.isfile(icon) else None)
    finally:
        app.log("pencere kapandı")
        if audio_stop:
            audio_stop.set()
        try:
            app.EXPORT_QUEUE.cancel("all")
        except Exception:
            pass
        for j in app.list_jobs():
            if j.state == "running" and j.proc and j.proc.poll() is None:
                j.cancelled = True
                j.proc.terminate()
        app.remove_instance_file()
        server.shutdown()


if __name__ == "__main__":
    main()
