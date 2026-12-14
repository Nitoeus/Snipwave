"""Snipwave v2 HTTP sunucusu, yerel dosya diyalogları ve yaşam döngüsü."""
import json
import mimetypes
import os
import re
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

from backend.config import (
    APP_DIR, APP_VERSION, CACHE, DATA_DIR, DESKTOP, FFMPEG, IMAGE_EXT, INSTANCE_FILE,
    MEDIA_EXT, NOWIN, PENDING_LOCK, PENDING_PATHS, PREFERRED_PORT, PROJECT_EXT,
    SUB_EXT, SYS_LANG, TOKEN, UPLOADS, log,
)
from backend.ffmpeg_ops import (
    EXPORT_QUEUE, PENDING_DELETES, PENDING_DELETES_LOCK, Job,
    active_export_paths, cancel_pending_delete, clear_finished_pending_deletes,
    collect_source_paths, export_worker, get_job, is_path_in_active_export,
    list_jobs, list_pending_deletes, prepare_export_params, prune_jobs,
    proxy_worker, schedule_pending_delete, send_to_recycle_bin,
    start_export_job,
)
from backend.media import (
    CAPS, MEDIA, MEDIA_LOCK, PROBE_SEM, cache_size, cleanup_cache,
    clear_media_locks, default_out_dir, detect_gpu, detect_silence,
    extract_snapshot, forget_media, get_extra, list_folder, list_subdirs,
    locate, make_thumb, make_thumb_strip, make_track_audio, make_wave,
    proxy_path, register_extra, register_media, unique_path,
)
from backend.updater import UPDATER
from backend.win_shell import (
    install_shell_integration, shell_integration_status, uninstall_shell_integration,
)

# ----------------------------------------------------------------- native dialogs
DLG_LOCK = threading.Lock()
DLG_SCRIPT = r'''
import sys, json, tkinter as tk
from tkinter import filedialog
a = json.loads(sys.argv[1])
root = tk.Tk(); root.withdraw(); root.attributes("-topmost", True); root.update()
VID = [("Video ve ses", "*.mp4 *.mov *.mkv *.webm *.avi *.m4v *.ts *.mts *.m2ts *.flv *.wmv *.3gp *.mp3 *.wav *.m4a *.aac *.ogg *.flac *.opus"),
       ("Videolar", "*.mp4 *.mov *.mkv *.webm *.avi *.m4v *.ts *.mts *.m2ts *.flv *.wmv *.3gp"),
       ("Ses dosyaları", "*.mp3 *.wav *.m4a *.aac *.ogg *.flac *.opus"), ("Tüm dosyalar", "*.*")]
k = a["kind"]
if k == "open":
    r = list(filedialog.askopenfilenames(parent=root, title="Video seç", filetypes=VID, initialdir=a.get("dir")))
elif k == "dir":
    r = filedialog.askdirectory(parent=root, title=a.get("title") or "Klasör seç", initialdir=a.get("dir")) or ""
elif k == "open_project":
    r = filedialog.askopenfilename(parent=root, title="Proje aç", initialdir=a.get("dir"),
        filetypes=[("Snipwave projesi", "*.snipwave"), ("Tüm dosyalar", "*.*")]) or ""
elif k == "save_project":
    r = filedialog.asksaveasfilename(parent=root, title="Projeyi kaydet", initialdir=a.get("dir"),
        initialfile=a.get("name") or "proje.snipwave", defaultextension=".snipwave",
        filetypes=[("Snipwave projesi", "*.snipwave"), ("Tüm dosyalar", "*.*")]) or ""
elif k == "open_image":
    r = filedialog.askopenfilename(parent=root, title="Filigran görseli seç", initialdir=a.get("dir"),
        filetypes=[("Görseller", "*.png *.jpg *.jpeg *.webp *.bmp"), ("Tüm dosyalar", "*.*")]) or ""
elif k == "open_sub":
    r = filedialog.askopenfilename(parent=root, title="Altyazı dosyası seç", initialdir=a.get("dir"),
        filetypes=[("Altyazılar", "*.srt *.ass *.vtt"), ("Tüm dosyalar", "*.*")]) or ""
else:
    r = filedialog.asksaveasfilename(parent=root, title="Dışa aktar", initialdir=a.get("dir"),
        initialfile=a.get("name"), defaultextension=a.get("ext"),
        filetypes=[(a.get("ext","").upper().strip(".") + " dosyası", "*" + a.get("ext","")), ("Tüm dosyalar", "*.*")]) or ""
root.destroy()
sys.stdout.write(json.dumps(r))
'''


def native_dialog(**kw):
    with DLG_LOCK:
        if DESKTOP["dialog"]:
            v = DESKTOP["dialog"](**kw)
            if isinstance(v, (list, tuple)):
                v = [os.path.normpath(p) for p in v if p]
                return v if kw.get("kind") == "open" else (v[0] if v else None)
            return os.path.normpath(v) if v else None
        env = dict(os.environ, PYTHONIOENCODING="utf-8")
        r = subprocess.run([sys.executable, "-c", DLG_SCRIPT, json.dumps(kw)], capture_output=True,
                           text=True, encoding="utf-8", errors="replace", env=env, creationflags=NOWIN)
        if r.returncode != 0:
            log("native_dialog failed:", (r.stderr or "").strip()[:200])
            return None
        try:
            v = json.loads(r.stdout.strip() or '""')
        except ValueError:
            return None
        if isinstance(v, list):
            return [os.path.normpath(p) for p in v]
        return os.path.normpath(v) if v else None


# ----------------------------------------------------------------- lifecycle
LIFE = {"ping": time.time(), "bye": 0.0}


def remove_instance_file():
    try:
        if os.path.isfile(INSTANCE_FILE):
            os.remove(INSTANCE_FILE)
    except OSError:
        pass


def watchdog(server):
    while True:
        time.sleep(2)
        if DESKTOP["on"]:
            continue
        busy = any(j.state == "running" for j in list_jobs())
        now = time.time()
        if busy:
            continue
        if LIFE["bye"] and LIFE["ping"] < LIFE["bye"] and now - LIFE["bye"] > 6:
            break
        if now - LIFE["ping"] > 900:
            break
    log("kapanıyor")
    remove_instance_file()
    server.shutdown()


# ----------------------------------------------------------------- http
class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def send_json(self, obj, code=200):
        b = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def send_file(self, path, ctype=None, cache=False):
        size = os.path.getsize(path)
        ext = os.path.splitext(path)[1].lower()
        ctype = ctype or {
            ".css": "text/css; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".svg": "image/svg+xml",
            ".png": "image/png",
        }.get(ext) or mimetypes.guess_type(path)[0] or "application/octet-stream"
        rng = self.headers.get("Range")
        start, end = 0, size - 1
        code = 200
        if rng:
            m = re.match(r"bytes=(\d*)-(\d*)", rng)
            if m:
                if m.group(1):
                    start = int(m.group(1))
                    if m.group(2):
                        end = min(int(m.group(2)), size - 1)
                elif m.group(2):
                    start = max(0, size - int(m.group(2)))
                if start >= size:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                code = 206
        length = max(0, end - start + 1)
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if code == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Cache-Control", "max-age=86400" if cache else "no-store")
        self.end_headers()
        try:
            with open(path, "rb") as f:
                f.seek(start)
                left = length
                while left > 0:
                    chunk = f.read(min(1 << 20, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (ConnectionError, OSError):
            pass

    def media(self, mid):
        with MEDIA_LOCK:
            m = MEDIA.get(mid)
        if not m:
            self.send_error(404)
            return None
        return m

    # ---------- GET
    def do_GET(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        p = u.path
        if p in ("/", "/index.html"):
            with open(os.path.join(APP_DIR, "index.html"), encoding="utf-8") as f:
                html = f.read().replace("__TOKEN__", TOKEN).replace("__SYSLANG__", SYS_LANG)
            b = html.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(b)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(b)
        elif p.startswith("/static/"):
            rel = unquote(p[8:]).lstrip("/\\")
            static_root = os.path.realpath(os.path.join(APP_DIR, "static"))
            f = os.path.realpath(os.path.join(static_root, rel))
            if rel and os.path.commonpath([static_root, f]) == static_root and os.path.isfile(f):
                self.send_file(f, cache=False)
            else:
                self.send_error(404)
        elif p.startswith("/assets/"):
            name = os.path.basename(p[8:])
            f = os.path.join(APP_DIR, "assets", name)
            if name and os.path.isfile(f):
                self.send_file(f, cache=False)
            else:
                self.send_error(404)
        elif p.startswith("/extra/"):
            eid = os.path.basename(p[7:])
            f = get_extra(eid)
            if f and os.path.isfile(f):
                self.send_file(f, cache=True)
            else:
                self.send_error(404)
        elif p.startswith("/media/"):
            m = self.media(p[7:])
            if m:
                ext = os.path.splitext(m["path"])[1].lower()
                ct = {".mkv": "video/webm", ".mov": "video/mp4", ".m4v": "video/mp4"}.get(ext)
                self.send_file(m["path"], ct)
        elif p.startswith("/proxy/"):
            mid = p[7:]
            pp = proxy_path(mid)
            with MEDIA_LOCK:
                exists = mid in MEDIA
            if exists and os.path.exists(pp):
                self.send_file(pp, "video/mp4")
            else:
                self.send_error(404)
        elif p == "/api/thumb":
            m = self.media(q.get("id", ""))
            if m:
                try:
                    idx = int(q.get("i", 0))
                    cnt = int(q.get("n", 1))
                except ValueError:
                    self.send_error(400)
                    return
                if idx < 0 or cnt < 1:
                    self.send_error(400)
                    return
                f = make_thumb(m, idx, cnt, q.get("hq") == "1")
                if f:
                    self.send_file(f, "image/jpeg", cache=True)
                else:
                    self.send_error(404)
        elif p == "/api/strip":
            m = self.media(q.get("id", ""))
            if m:
                try:
                    cnt = max(4, min(32, int(q.get("n", 16) or 16)))
                except ValueError:
                    self.send_error(400)
                    return
                f = make_thumb_strip(m, cnt)
                if f:
                    self.send_file(f, "image/jpeg", cache=True)
                else:
                    self.send_error(404)
        elif p == "/api/wave":
            m = self.media(q.get("id", ""))
            if m:
                try:
                    tr = int(q.get("t", 0) or 0)
                except ValueError:
                    self.send_error(400)
                    return
                if tr < 0:
                    self.send_error(400)
                    return
                f = make_wave(m, tr)
                if f:
                    self.send_file(f, "image/png", cache=True)
                else:
                    self.send_error(404)
        elif p.startswith("/track/"):
            parts = p.split("/")
            with MEDIA_LOCK:
                m = MEDIA.get(parts[2]) if len(parts) > 3 else None
            f = make_track_audio(m, int(parts[3])) if m and parts[3].isdigit() else None
            if f:
                self.send_file(f, "audio/mp4", cache=True)
            else:
                self.send_error(404)
        elif p == "/api/job":
            j = get_job(q.get("id", ""))
            self.send_json(j.to_json() if j else {"state": "missing"})
        elif p == "/api/queue":
            self.send_json({"items": EXPORT_QUEUE.list()})
        elif p == "/api/pending_files":
            self.send_response(405)
            self.send_header("Allow", "POST")
            self.send_header("Content-Length", "0")
            self.end_headers()
        elif p == "/api/pending_deletes":
            self.send_json({"items": list_pending_deletes(), "activeExportPaths": active_export_paths()})
        elif p == "/api/shell_integration":
            self.send_json(shell_integration_status())
        elif p == "/api/update/status":
            self.send_json(UPDATER.status())
        elif p == "/api/caps":
            self.send_json({"gpu": CAPS["gpu"], "hevcGpu": CAPS["hevcGpu"], "ready": CAPS["ready"],
                            "ffmpeg": bool(FFMPEG), "ffmpegVersion": CAPS.get("ffmpeg", ""),
                            "version": APP_VERSION, "sysLang": SYS_LANG, "desktop": DESKTOP["on"],
                            "dataDir": DATA_DIR, "cacheDir": CACHE, "outDir": default_out_dir()})
        else:
            self.send_error(404)

    # ---------- PUT
    def do_PUT(self):
        u = urlparse(self.path)
        if u.path != "/api/upload" or self.headers.get("X-Token") != TOKEN:
            self.send_error(403)
            return
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        name = os.path.basename(unquote(q.get("name", "video.mp4"))) or "video.mp4"
        name = re.sub(r'[<>:"/\\|?*]', "_", name)
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            self.send_error(400)
            return
        if length < 0:
            self.send_error(400)
            return
        key = hashlib_key(name, length, q.get("mtime", ""))
        dest = os.path.join(UPLOADS, f"{key}_{name}")
        part = dest + ".part"
        try:
            same = os.path.exists(dest) and os.path.getsize(dest) == length
            sink = open(os.devnull, "wb") if same else open(part, "wb")
            with sink as f:
                left = length
                while left > 0:
                    chunk = self.rfile.read(min(1 << 20, left))
                    if not chunk:
                        break
                    f.write(chunk)
                    left -= len(chunk)
            if left > 0:
                raise ValueError("Eksik yükleme verisi.")
            if not same:
                os.replace(part, dest)
            self.send_json(register_media(dest, uploaded=True))
        except Exception as ex:
            if os.path.exists(part):
                try:
                    os.remove(part)
                except OSError:
                    pass
            self.send_json({"error": str(ex)}, 400)

    # ---------- POST
    def do_POST(self):
        u = urlparse(self.path)
        p = u.path
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if p == "/api/bye":
            if self.headers.get("X-Token") != TOKEN and q.get("token") != TOKEN:
                self.send_error(403)
                return
            LIFE["bye"] = time.time()
            self.send_json({})
            return
        if self.headers.get("X-Token") != TOKEN:
            self.send_error(403)
            return
        try:
            n = int(self.headers.get("Content-Length", 0) or 0)
        except ValueError:
            self.send_error(400)
            return
        if n < 0:
            self.send_error(400)
            return
        if n > 16 * 1024 * 1024:
            self.send_error(413)
            return
        try:
            body = json.loads(self.rfile.read(n) or b"{}")
        except ValueError:
            body = {}
        try:
            self.route_post(p, body)
        except Exception as ex:
            log("post error", p, ex)
            self.send_json({"error": str(ex)}, 400)

    def route_post(self, p, body):
        if p == "/api/ping":
            LIFE["ping"] = time.time()
            self.send_json({"ok": True})
        elif p == "/api/lang":
            DESKTOP["lang"] = "tr" if body.get("lang") == "tr" else "en"
            self.send_json({"ok": True})
        elif p == "/api/force_close":
            fn = DESKTOP.get("force_close")
            if fn:
                fn()
            self.send_json({"ok": True})
        elif p == "/api/update/check":
            self.send_json(UPDATER.check(force=True))
        elif p == "/api/update/download":
            self.send_json(UPDATER.start_download())
        elif p == "/api/update/apply":
            self.send_json(UPDATER.apply_update())
        elif p == "/api/open_url":
            url = str(body.get("url") or "")
            if url.startswith("https://github.com/"):
                webbrowser.open(url)
            self.send_json({"ok": True})
        elif p == "/api/shell_integration":
            act = body.get("action")
            if act == "install":
                lang = body.get("lang") or DESKTOP.get("lang") or SYS_LANG
                self.send_json(install_shell_integration(lang=lang))
            elif act == "uninstall":
                self.send_json(uninstall_shell_integration())
            else:
                raise ValueError("Geçersiz işlem.")
        elif p == "/api/pending_files":
            with PENDING_LOCK:
                paths = list(PENDING_PATHS)
                PENDING_PATHS.clear()
            self.send_json({"paths": paths})
        elif p == "/api/open_external":
            paths = [os.path.abspath(x) for x in (body.get("paths") or []) if x and os.path.exists(x)]
            if paths:
                if DESKTOP.get("on_open_paths"):
                    DESKTOP["on_open_paths"](paths)
                else:
                    with PENDING_LOCK:
                        PENDING_PATHS.extend(paths)
            self.send_json({"ok": True, "count": len(paths)})
        elif p == "/api/cache":
            removed = 0
            if body.get("action") == "clear":
                for f in os.listdir(CACHE):
                    fp = os.path.join(CACHE, f)
                    try:
                        if os.path.isfile(fp):
                            sz = os.path.getsize(fp)
                            os.remove(fp)
                            removed += sz
                    except OSError:
                        pass
                clear_media_locks()
            self.send_json({"removed": removed, "size": cache_size()})
        elif p == "/api/probe":
            if body.get("priority"):
                self.send_json(register_media(body["path"]))
            else:
                with PROBE_SEM:
                    self.send_json(register_media(body["path"]))
        elif p == "/api/pick_files":
            paths = native_dialog(kind="open", dir=body.get("dir")) or []
            self.send_json({"paths": paths})
        elif p == "/api/pick_image":
            path = native_dialog(kind="open_image", dir=body.get("dir"))
            if not path:
                self.send_json({"cancelled": True})
                return
            self.send_json(register_extra(path))
        elif p == "/api/register_extra":
            self.send_json(register_extra(body.get("path") or ""))
        elif p == "/api/pick_sub":
            path = native_dialog(kind="open_sub", dir=body.get("dir"))
            if not path:
                self.send_json({"cancelled": True})
                return
            self.send_json(_read_sub_file(path))
        elif p == "/api/read_srt":
            self.send_json(_read_sub_file(body.get("path") or ""))
        elif p == "/api/project/save":
            path = body.get("path")
            if not path or body.get("saveAs"):
                path = native_dialog(kind="save_project", dir=body.get("dir"), name=body.get("name") or "proje.snipwave")
            if not path:
                self.send_json({"cancelled": True})
                return
            if not path.lower().endswith(PROJECT_EXT):
                path += PROJECT_EXT
            os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
            with open(path, "w", encoding="utf-8") as f:
                json.dump(body.get("project") or {}, f, ensure_ascii=False, indent=2)
            self.send_json({"path": os.path.abspath(path)})
        elif p == "/api/project/load":
            path = body.get("path")
            if not path:
                path = native_dialog(kind="open_project", dir=body.get("dir"))
            if not path:
                self.send_json({"cancelled": True})
                return
            path = os.path.abspath(path)
            if not os.path.isfile(path):
                raise ValueError("Proje dosyası bulunamadı.")
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
            if not isinstance(data, dict):
                raise ValueError("Geçersiz proje dosyası.")
            self.send_json({"path": path, "project": data})
        elif p == "/api/silence":
            with MEDIA_LOCK:
                m = MEDIA.get(body.get("id"))
            if not m:
                raise ValueError("Medya bulunamadı.")
            if not m["hasAudio"]:
                raise ValueError("Bu dosyada ses akışı yok.")
            segs = detect_silence(
                m["path"],
                noise_db=float(body.get("noiseDb", -35)),
                min_dur=float(body.get("minDur", 0.6)),
                duration=m["duration"],
                track=int(body.get("track", 0) or 0),
            )
            self.send_json({"segments": segs})
        elif p == "/api/snapshot":
            with MEDIA_LOCK:
                m = MEDIA.get(body.get("id"))
            if not m or m.get("isAudio"):
                raise ValueError("Kare yakalamak için geçerli bir video klibi seçili olmalı.")
            out_dir = body.get("outDir") or default_out_dir()
            name = body.get("name") or (os.path.splitext(m["name"])[0] + "_kare.png")
            if body.get("ask"):
                out = native_dialog(kind="save", dir=out_dir, name=name, ext=".png")
                if not out:
                    self.send_json({"cancelled": True})
                    return
            else:
                out = unique_path(out_dir, name)
            res = extract_snapshot(m["path"], float(body.get("t", 0) or 0), out, fx=body.get("fx"))
            self.send_json(res)
        elif p == "/api/folder":
            d = body.get("path")
            if not d:
                d = native_dialog(kind="dir", dir=body.get("dir"), title="Klip klasörünü seç")
                if not d:
                    self.send_json({"cancelled": True})
                    return
            if not os.path.isdir(d):
                raise ValueError("Klasör bulunamadı: " + d)
            d = os.path.abspath(d)
            parent = os.path.dirname(d)
            self.send_json({"dir": d, "parent": parent if parent != d else None,
                            "dirs": list_subdirs(d), "files": list_folder(d)})
        elif p == "/api/locate":
            kind = "dir" if body.get("kind") == "dir" else "file"
            name = os.path.basename(str(body.get("name") or ""))
            if not name:
                raise ValueError("Ad yok.")
            size = body.get("size")
            path = locate(kind, name, size=int(size) if size is not None else None,
                          mtime=float(body["mtime"]) if body.get("mtime") else None,
                          children=body.get("children") or [], hints=body.get("hints") or [])
            log("locate", kind, name, "->", path)
            self.send_json({"path": path})
        elif p == "/api/pick_dir":
            d = native_dialog(kind="dir", dir=body.get("dir"), title="Kaydetme klasörü")
            self.send_json({"path": d})
        elif p == "/api/save_dialog":
            path = native_dialog(kind="save", dir=body.get("dir"), name=body.get("name"), ext=body.get("ext"))
            self.send_json({"path": path})
        elif p == "/api/export":
            clips, W, H, base_fps, o, out, aclips = prepare_export_params(body)
            job = start_export_job(out, collect_source_paths(clips, aclips, o))
            threading.Thread(target=export_worker, args=(job, clips, W, H, base_fps, o, out, aclips),
                             daemon=True).start()
            self.send_json(job.to_json())
        elif p == "/api/queue/add":
            items = body.get("items") if "items" in body else body
            added = EXPORT_QUEUE.add(items)
            self.send_json({"added": added, "items": EXPORT_QUEUE.list()})
        elif p == "/api/queue/cancel":
            EXPORT_QUEUE.cancel(body.get("id"))
            self.send_json({"items": EXPORT_QUEUE.list()})
        elif p == "/api/queue/clear":
            EXPORT_QUEUE.clear()
            self.send_json({"items": EXPORT_QUEUE.list()})
        elif p == "/api/proxy":
            with MEDIA_LOCK:
                m = MEDIA.get(body.get("id"))
            if not m:
                raise ValueError("Video bulunamadı.")
            prune_jobs()
            job = Job("proxy")
            threading.Thread(target=proxy_worker, args=(job, m), daemon=True).start()
            self.send_json(job.to_json())
        elif p == "/api/cancel":
            j = get_job(body.get("id"))
            if j and j.state == "running":
                j.cancelled = True
                if j.proc and j.proc.poll() is None:
                    j.proc.terminate()
            self.send_json({"ok": True})
        elif p == "/api/reveal":
            path = body.get("path")
            if path and os.path.exists(path):
                if os.path.isdir(path):
                    subprocess.Popen(["explorer", os.path.normpath(path)])
                else:
                    subprocess.Popen(["explorer", "/select,", os.path.normpath(path)])
            self.send_json({"ok": True})
        elif p == "/api/openfile":
            path = body.get("path")
            if path and os.path.exists(path):
                os.startfile(path)
            self.send_json({"ok": True})
        elif p == "/api/trash":
            path = os.path.abspath(body.get("path") or "")
            if not (os.path.isfile(path) and os.path.splitext(path)[1].lower() in (MEDIA_EXT | IMAGE_EXT)):
                raise ValueError("Dosya bulunamadı.")
            if is_path_in_active_export(path):
                entry = schedule_pending_delete(path)
                self.send_json({"ok": True, "deferred": True, "pending": entry})
                return
            forget_media(path)
            send_to_recycle_bin(path)
            self.send_json({"ok": True, "deferred": False})
        elif p == "/api/pending_deletes/cancel":
            cancel_pending_delete(body.get("path") or "")
            self.send_json({"ok": True, "items": list_pending_deletes()})
        elif p == "/api/pending_deletes/clear":
            clear_finished_pending_deletes()
            self.send_json({"ok": True, "items": list_pending_deletes()})
        elif p == "/api/rename":
            path = os.path.abspath(body.get("path") or "")
            name = os.path.basename((body.get("name") or "").strip())
            if not os.path.isfile(path):
                raise ValueError("Dosya bulunamadı.")
            norm = os.path.normcase(path)
            with PENDING_DELETES_LOCK:
                pdel_busy = norm in PENDING_DELETES and PENDING_DELETES[norm]["state"] in ("waiting", "deleting")
            if is_path_in_active_export(path) or pdel_busy:
                raise ValueError("Bu dosya şu an dışa aktarılıyor veya silinmek üzere bekliyor.")
            if not name or re.search(r'[<>:"/\\|?*]', name) or name.strip(". ") == "":
                raise ValueError('Geçersiz dosya adı. Şu karakterler kullanılamaz: < > : " / \\ | ? *')
            dest = os.path.join(os.path.dirname(path), name)
            if os.path.exists(dest) and os.path.normcase(dest) != os.path.normcase(path):
                raise ValueError("Bu adla bir dosya zaten var.")
            forget_media(path)
            os.rename(path, dest)
            self.send_json({"path": dest, "name": name})
        elif p == "/api/classify":
            out = []
            for path in body.get("paths") or []:
                if not path:
                    continue
                path = os.path.abspath(path)
                ext = os.path.splitext(path)[1].lower()
                if os.path.isdir(path):
                    out.append({"path": path, "kind": "dir"})
                elif os.path.isfile(path) and ext == PROJECT_EXT:
                    out.append({"path": path, "kind": "project"})
                elif os.path.isfile(path) and ext in MEDIA_EXT:
                    out.append({"path": path, "kind": "file"})
                else:
                    out.append({"path": path, "kind": "other"})
            self.send_json({"items": out})
        elif p == "/api/copyfile":
            path = body.get("path")
            if not (path and os.path.exists(path)):
                raise ValueError("Dosya bulunamadı.")
            r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command",
                                "Set-Clipboard -LiteralPath $env:KLIP_FILE"], capture_output=True, text=True,
                               env=dict(os.environ, KLIP_FILE=path), creationflags=NOWIN, timeout=20)
            if r.returncode != 0:
                raise ValueError("Panoya kopyalanamadı: " + (r.stderr or "")[:200])
            self.send_json({"ok": True})
        else:
            self.send_error(404)


def hashlib_key(name, length, mtime):
    import hashlib
    return hashlib.sha1(f"{name}|{length}|{mtime}".encode()).hexdigest()[:10]


def _read_sub_file(path):
    path = os.path.abspath(path)
    if not os.path.isfile(path) or os.path.splitext(path)[1].lower() not in SUB_EXT:
        raise ValueError("Altyazı dosyası bulunamadı (.srt/.ass/.vtt).")
    with open(path, encoding="utf-8", errors="replace") as f:
        text = f.read()
    return {"path": path, "name": os.path.basename(path), "content": text}


def find_browser():
    if os.name != "nt":
        return None
    import winreg
    for exe in ("msedge.exe", "chrome.exe", "brave.exe", "vivaldi.exe"):
        for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            try:
                with winreg.OpenKey(hive, "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\" + exe) as k:
                    v = winreg.QueryValue(k, None)
                    if v and os.path.exists(v.strip('"')):
                        return v.strip('"')
            except OSError:
                pass
    return None


class Server(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"
    daemon_threads = True
    request_queue_size = 64


def start_server():
    if not FFMPEG:
        log("ffmpeg bulunamadi")
        raise RuntimeError("FFmpeg bulunamadı.")
    threading.Thread(target=cleanup_cache, daemon=True).start()
    threading.Thread(target=detect_gpu, daemon=True).start()
    threading.Thread(target=UPDATER.check_silent, daemon=True).start()
    try:
        server = Server(("127.0.0.1", PREFERRED_PORT), H)
    except OSError:
        server = Server(("127.0.0.1", 0), H)
    server.daemon_threads = True
    port = server.server_address[1]
    url = f"http://127.0.0.1:{port}/"
    try:
        with open(INSTANCE_FILE, "w", encoding="utf-8") as f:
            json.dump({"port": port, "token": TOKEN, "pid": os.getpid()}, f)
    except OSError:
        pass
    log("basladi", APP_VERSION, url, "ffmpeg:", FFMPEG)
    return server, url


def main():
    cli_paths = [os.path.abspath(a) for a in sys.argv[1:] if a and not a.startswith("-") and os.path.exists(a)]
    if cli_paths:
        with PENDING_LOCK:
            PENDING_PATHS.extend(cli_paths)
    try:
        server, url = start_server()
    except RuntimeError as ex:
        print(ex, "Kurmak için: python -m pip install imageio-ffmpeg")
        sys.exit(1)
    if "--no-browser" not in sys.argv:
        b = find_browser()
        if b:
            subprocess.Popen([b, f"--app={url}", "--window-size=1560,960"])
        else:
            webbrowser.open(url)
    threading.Thread(target=watchdog, args=(server,), daemon=True).start()
    print("Snipwave çalışıyor:", url)
    try:
        server.serve_forever()
    finally:
        remove_instance_file()
