"""Snipwave v2 medya çözümleme, GPU tespiti, önbellek, sessizlik ve kare yakalama."""
import hashlib
import os
import re
import threading
import time

from backend.config import (
    APP_NAME, CACHE, CACHE_LIMIT, FFMPEG, IMAGE_EXT, MEDIA_EXT, UPLOADS, log, run,
)


def num(v):
    return f"{v:.6f}".rstrip("0").rstrip(".") or "0"


def parse_fx(fx):
    """Klip renk/döndürme efektlerini normalize eder."""
    fx = fx or {}
    br = float(fx.get("brightness", 0) or 0)
    if abs(br) > 1.0:
        br /= 100.0
    br = max(-0.5, min(0.5, br))
    ct = max(0.5, min(2.0, float(fx.get("contrast", 1) if fx.get("contrast") is not None else 1)))
    sat = max(0.0, min(2.0, float(fx.get("saturation", 1) if fx.get("saturation") is not None else 1)))
    sh = max(0.0, min(2.0, float(fx.get("sharpen", 0) or 0)))
    rot = int(fx.get("rotate", 0) or 0) % 360
    if rot not in (0, 90, 180, 270):
        rot = 0
    return {
        "brightness": br,
        "contrast": ct,
        "saturation": sat,
        "sharpen": sh,
        "rotate": rot,
        "flipH": bool(fx.get("flipH")),
        "flipV": bool(fx.get("flipV")),
    }


def build_fx_vf(fx):
    """Döndürme, aynalama, renk (eq) ve keskinlik (unsharp) filtre listesi döner."""
    f = parse_fx(fx)
    parts = []
    if f["rotate"] == 90:
        parts.append("transpose=1")
    elif f["rotate"] == 180:
        parts.append("transpose=2,transpose=2")
    elif f["rotate"] == 270:
        parts.append("transpose=2")
    if f["flipH"]:
        parts.append("hflip")
    if f["flipV"]:
        parts.append("vflip")
    if abs(f["brightness"]) > 1e-3 or abs(f["contrast"] - 1.0) > 1e-3 or abs(f["saturation"] - 1.0) > 1e-3:
        parts.append(f"eq=brightness={num(f['brightness'])}:contrast={num(f['contrast'])}:saturation={num(f['saturation'])}")
    if f["sharpen"] > 0.01:
        parts.append(f"unsharp=5:5:{num(f['sharpen'])}:5:5:0.0")
    return parts


# ----------------------------------------------------------------- probe
def probe(path):
    r = run([FFMPEG, "-hide_banner", "-i", path], timeout=60)
    s = r.stderr
    m = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", s)
    if not m:
        raise ValueError("Video süresi okunamadı. Dosya bozuk ya da desteklenmiyor olabilir.")
    dur = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
    vm = None
    for line in re.findall(r"Stream #\S+.*?: Video: (.*)", s):
        if "attached pic" not in line:
            vm = line
            break
    am = re.search(r"Stream #\S+.*?: Audio: (\w+)", s)
    tracks = len(re.findall(r"Stream #\S+.*?: Audio: ", s))
    br = re.search(r"bitrate: (\d+) kb/s", s)
    if not vm:
        if not am:
            raise ValueError("Bu dosyada video ya da ses akışı yok.")
        return {"duration": dur, "width": 0, "height": 0, "fps": 0, "vcodec": None, "isAudio": True,
                "hasAudio": True, "acodec": am.group(1), "audioTracks": tracks,
                "bitrate": int(br.group(1)) if br else None}
    vline = vm
    vcodec = vline.split()[0].rstrip(",")
    rm = re.search(r"[ ,](\d{2,5})x(\d{2,5})[ ,\[]", vline + " ")
    w, h = (int(rm.group(1)), int(rm.group(2))) if rm else (1920, 1080)
    fm = re.search(r"([\d.]+) fps", vline) or re.search(r"([\d.]+)k? tbr", vline)
    fps = float(fm.group(1)) if fm else 30.0
    rot = re.search(r"rotation of (-?[\d.]+) degrees", s)
    if rot and abs(abs(float(rot.group(1))) % 180 - 90) < 1:
        w, h = h, w
    return {
        "duration": dur, "width": w, "height": h, "fps": round(fps, 3), "isAudio": False,
        "vcodec": vcodec, "hasAudio": bool(am), "acodec": am.group(1) if am else None, "audioTracks": tracks,
        "bitrate": int(br.group(1)) if br else None,
    }


# ----------------------------------------------------------------- gpu detection
CAPS = {"gpu": [], "hevcGpu": [], "ready": False}


def _probe_enc(enc):
    try:
        r = run([FFMPEG, "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i",
                 "color=s=256x256:d=0.1", "-c:v", enc, "-f", "null", "-"], timeout=20)
        return r.returncode == 0
    except Exception:
        return False


def detect_gpu():
    found, hevc_found = [], []
    for key, h264_enc, hevc_enc in (("nvenc", "h264_nvenc", "hevc_nvenc"),
                                    ("qsv", "h264_qsv", "hevc_qsv"),
                                    ("amf", "h264_amf", "hevc_amf")):
        if _probe_enc(h264_enc):
            found.append(key)
        if _probe_enc(hevc_enc):
            hevc_found.append(key)
    CAPS["gpu"] = found
    CAPS["hevcGpu"] = hevc_found
    try:
        CAPS["ffmpeg"] = (run([FFMPEG, "-version"], timeout=10).stdout.splitlines() or [""])[0].replace("ffmpeg version ", "").split(" Copyright")[0]
    except Exception:
        CAPS["ffmpeg"] = ""
    CAPS["ready"] = True
    log("gpu:", found, "hevc:", hevc_found)


# ----------------------------------------------------------------- media registry
MEDIA = {}
MEDIA_LOCK = threading.Lock()
EXTRA_FILES = {}


def register_media(path, uploaded=False):
    path = os.path.abspath(path)
    st = os.stat(path)
    mid = hashlib.sha1(f"{path}|{st.st_size}|{st.st_mtime}".encode()).hexdigest()[:16]
    with MEDIA_LOCK:
        if mid in MEDIA:
            return MEDIA[mid]
    info = probe(path)
    info.update({
        "id": mid, "path": path, "name": os.path.basename(path), "size": st.st_size,
        "mtime": st.st_mtime, "uploaded": uploaded,
    })
    with MEDIA_LOCK:
        MEDIA[mid] = info
    return info


def forget_media(path):
    key = os.path.normcase(os.path.abspath(path))
    removed_ids = []
    with MEDIA_LOCK:
        for mid in [k for k, m in MEDIA.items() if os.path.normcase(m["path"]) == key]:
            del MEDIA[mid]
            removed_ids.append(mid)
    if removed_ids:
        _prune_locks_for_ids(set(removed_ids))


def register_extra(path):
    """Filigran görseli gibi ek yerel dosyayı güvenli bir kimlikle kaydeder."""
    path = os.path.abspath(path)
    if not os.path.isfile(path) or os.path.splitext(path)[1].lower() not in IMAGE_EXT:
        raise ValueError("Desteklenen görsel dosyası bulunamadı.")
    eid = hashlib.sha1(path.encode("utf-8")).hexdigest()[:16]
    with MEDIA_LOCK:
        EXTRA_FILES[eid] = path
    return {"id": eid, "path": path, "name": os.path.basename(path), "url": f"/extra/{eid}"}


def get_extra(eid):
    with MEDIA_LOCK:
        return EXTRA_FILES.get(eid)


def default_out_dir():
    v = os.path.join(os.path.expanduser("~"), "Videos")
    if not os.path.isdir(v):
        v = os.path.join(os.path.expanduser("~"), "Desktop")
    return os.path.join(v, APP_NAME)


def list_folder(d):
    files = []
    for entry in os.scandir(d):
        try:
            if entry.is_file() and os.path.splitext(entry.name)[1].lower() in MEDIA_EXT:
                st = entry.stat()
                files.append({"path": entry.path, "name": entry.name, "size": st.st_size, "mtime": st.st_mtime})
        except OSError:
            pass
    files.sort(key=lambda f: f["mtime"], reverse=True)
    return files[:1000]


SKIP_DIRS = {"appdata", "windows", "program files", "program files (x86)", "programdata", "node_modules",
             "system volume information", "$recycle.bin", "recovery", "perflogs", "msocache", "__pycache__"}


def search_roots(hints):
    home = os.path.expanduser("~")
    roots = []
    for h in hints or []:
        if h and os.path.isdir(h):
            roots += [(h, 2), (os.path.dirname(h), 2)]
    for sub in ("Desktop", "Videos", "Downloads", "Documents", "Pictures", "Music", "OneDrive"):
        roots.append((os.path.join(home, sub), 5))
    roots.append((home, 4))
    if os.name == "nt":
        import string
        for letter in string.ascii_uppercase:
            drv = f"{letter}:\\"
            if os.path.exists(drv):
                roots.append((drv, 4))
    seen, out = set(), []
    for r, d in roots:
        k = os.path.normcase(os.path.abspath(r))
        if k not in seen and os.path.isdir(r):
            seen.add(k)
            out.append((r, d))
    return out


def walk_limited(root, depth, deadline, visited):
    stack = [(root, 0)]
    while stack:
        if time.time() > deadline:
            return
        d, lvl = stack.pop()
        key = os.path.normcase(d)
        if key in visited:
            continue
        visited.add(key)
        try:
            entries = list(os.scandir(d))
        except OSError:
            continue
        yield d, entries
        if lvl < depth:
            for e in entries:
                try:
                    if e.is_dir(follow_symlinks=False) and not e.name.startswith((".", "$")) \
                            and e.name.lower() not in SKIP_DIRS:
                        stack.append((e.path, lvl + 1))
                except OSError:
                    pass


def locate(kind, name, size=None, mtime=None, children=(), hints=(), budget=6.0):
    deadline = time.time() + budget
    visited = set()
    want = [(c.get("name"), c.get("size")) for c in children or [] if c.get("name")]
    for root, depth in search_roots(hints):
        for d, entries in walk_limited(root, depth, deadline, visited):
            if kind == "file":
                for e in entries:
                    if e.name == name:
                        try:
                            st = e.stat()
                            if e.is_file() and (size is None or st.st_size == size) and \
                                    (mtime is None or abs(st.st_mtime - mtime) < 3):
                                return e.path
                        except OSError:
                            pass
            elif os.path.basename(os.path.normpath(d)).lower() == name.lower() and dir_matches(d, want):
                return d
        if time.time() > deadline:
            break
    return None


def dir_matches(path, want):
    if not want:
        return True
    hits = 0
    for n, s in want:
        p = os.path.join(path, n)
        try:
            if os.path.isfile(p) and (s is None or os.path.getsize(p) == s):
                hits += 1
        except OSError:
            pass
    return hits >= max(1, min(3, len(want)))


def count_dir(d, deadline, cap=9999):
    """Klasördeki medya dosyalarını ve alt klasörleri sayar (alt klasörlere inmez).

    Süre bütçesi dolarsa ya da klasör okunamazsa None döner; arayüz o klasörde sayı göstermez.
    """
    media = subs = 0
    try:
        with os.scandir(d) as it:
            for e in it:
                if time.time() > deadline:
                    return None
                try:
                    if e.is_file():
                        if os.path.splitext(e.name)[1].lower() in MEDIA_EXT:
                            media += 1
                            if media >= cap:
                                break
                    elif e.is_dir() and not e.name.startswith((".", "$")) and e.name.lower() not in SKIP_DIRS:
                        subs += 1
                except OSError:
                    pass
    except OSError:
        return None
    return media, subs


def list_subdirs(d, budget=1.5):
    out = []
    try:
        for e in os.scandir(d):
            try:
                if e.is_dir() and not e.name.startswith((".", "$")) and e.name.lower() not in SKIP_DIRS:
                    out.append({"name": e.name, "path": e.path})
            except OSError:
                pass
    except OSError:
        pass
    out.sort(key=lambda x: x["name"].lower())
    out = out[:300]
    deadline = time.time() + budget
    for x in out:
        c = count_dir(x["path"], deadline)
        if c is not None:
            x["count"], x["subs"] = c
    return out


def unique_path(d, name):
    os.makedirs(d, exist_ok=True)
    base, ext = os.path.splitext(name)
    p = os.path.join(d, name)
    k = 2
    while os.path.exists(p):
        p = os.path.join(d, f"{base} ({k}){ext}")
        k += 1
    return p


def proxy_path(mid):
    return os.path.join(CACHE, f"{mid}_proxy.mp4")


# ----------------------------------------------------------------- thumbs / wave / silence / snapshot
THUMB_SEM = threading.Semaphore(4)
PROBE_SEM = threading.Semaphore(4)
WAVE_LOCKS = {}
TRACK_LOCKS = {}
STRIP_LOCKS = {}
LOCKS_GUARD = threading.Lock()
LOCK_TABLE_LIMIT = 512


def _prune_unlocked(table):
    if len(table) <= LOCK_TABLE_LIMIT:
        return
    removable = [k for k, lk in table.items() if not lk.locked()]
    drop_n = max(len(table) - LOCK_TABLE_LIMIT // 2, 0)
    for k in removable[:drop_n]:
        table.pop(k, None)


def _prune_locks_for_ids(mids):
    with LOCKS_GUARD:
        for table in (WAVE_LOCKS, TRACK_LOCKS, STRIP_LOCKS):
            for k in [key for key in table if isinstance(key, tuple) and key[0] in mids]:
                if not table[k].locked():
                    table.pop(k, None)


def clear_media_locks():
    with LOCKS_GUARD:
        for table in (WAVE_LOCKS, TRACK_LOCKS, STRIP_LOCKS):
            for k in [key for key, lk in table.items() if not lk.locked()]:
                table.pop(k, None)


def _get_lock(table, key):
    with LOCKS_GUARD:
        lock = table.get(key)
        if lock is None:
            _prune_unlocked(table)
            lock = threading.Lock()
            table[key] = lock
        return lock


def make_thumb(m, i, n, hq=False):
    out = os.path.join(CACHE, f"{m['id']}_t{n}_{i}{'h' if hq else ''}.jpg")
    if os.path.exists(out):
        return out
    t = (i + 0.5) / n * m["duration"]
    hgt = 180 if hq else 96
    vf = f"scale=-2:{hgt}" if m["width"] >= m["height"] else f"scale=-2:{int(hgt * 1.25)}"
    with THUMB_SEM:
        for tt in (t, max(0, t - 1.0), 0):
            if os.path.exists(out):
                return out
            tmp = f"{out}.{threading.get_ident()}.part.jpg"
            r = run([FFMPEG, "-v", "error", "-ss", f"{tt:.3f}", "-i", m["path"], "-frames:v", "1",
                     "-vf", vf, "-q:v", "5", "-y", tmp], timeout=30)
            if r.returncode == 0 and os.path.exists(tmp) and os.path.getsize(tmp) > 0:
                try:
                    os.replace(tmp, out)
                except OSError:
                    pass
                return out if os.path.exists(out) else None
            try:
                os.remove(tmp)
            except OSError:
                pass
    return None


def make_thumb_strip(m, n=16):
    """Tek FFmpeg geçişiyle zaman çizelgesi için yatay sprite kare şeridi üretir."""
    if not m or m.get("isAudio"):
        return None
    n = max(4, min(32, int(n or 16)))
    out = os.path.join(CACHE, f"{m['id']}_strip_{n}.jpg")
    lock = _get_lock(STRIP_LOCKS, (m["id"], n))
    with lock:
        if os.path.exists(out) and os.path.getsize(out) > 0:
            return out
        tw, th = (160, 90) if (m.get("width") or 16) >= (m.get("height") or 9) else (90, 160)
        dur = max(0.2, float(m.get("duration") or 1.0))
        tmp = f"{out}.{threading.get_ident()}.part.jpg"
        try:
            ok = False
            if dur > 20.0:
                max_t = max(0.1, dur - 0.25)
                args = [FFMPEG, "-v", "error"]
                fc = []
                for i in range(n):
                    tt = (i + 0.5) / n * max_t
                    args += ["-noaccurate_seek", "-ss", f"{tt:.3f}", "-i", m["path"]]
                    fc.append(f"[{i}:v]scale={tw}:{th}:force_original_aspect_ratio=increase,crop={tw}:{th},setpts=PTS-STARTPTS[v{i}]")
                stack = "".join(f"[v{i}]" for i in range(n)) + f"hstack=inputs={n}[out]"
                fc.append(stack)
                args += ["-filter_complex", ";".join(fc), "-map", "[out]", "-frames:v", "1", "-q:v", "6", "-y", tmp]
                r = run(args, timeout=45)
                ok = r.returncode == 0 and os.path.exists(tmp) and os.path.getsize(tmp) > 0
            if not ok:
                fps_expr = f"{n / dur:.6f}"
                vf = f"fps={fps_expr},scale={tw}:{th}:force_original_aspect_ratio=increase,crop={tw}:{th},tile={n}x1:padding=0:margin=0"
                r = run([FFMPEG, "-v", "error", "-i", m["path"], "-vf", vf, "-frames:v", "1", "-q:v", "6", "-y", tmp], timeout=45)
                ok = r.returncode == 0 and os.path.exists(tmp) and os.path.getsize(tmp) > 0
            if ok:
                os.replace(tmp, out)
                return out
            return None
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass


def make_wave(m, track=0):
    out = os.path.join(CACHE, f"{m['id']}_wave2{'' if not track else '_t' + str(track)}.png")
    lock = _get_lock(WAVE_LOCKS, (m["id"], track))
    with lock:
        if os.path.exists(out) and os.path.getsize(out) > 0:
            return out
        if not m["hasAudio"] or track >= int(m.get("audioTracks") or 1):
            return None
        tmp = out + ".part.png"
        try:
            r = run([FFMPEG, "-v", "error", "-i", m["path"], "-vn", "-sn", "-dn", "-filter_complex",
                     f"[0:a:{track}]aresample=8000,aformat=channel_layouts=mono,showwavespic=s=4000x180:colors=#c4b5fd:scale=sqrt:filter=peak:draw=full",
                     "-frames:v", "1", "-y", tmp], timeout=600)
            if r.returncode == 0 and os.path.exists(tmp) and os.path.getsize(tmp) > 0:
                os.replace(tmp, out)
                return out
            return None
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass


def make_track_audio(m, track):
    out = os.path.join(CACHE, f"{m['id']}_track{track}.m4a")
    lock = _get_lock(TRACK_LOCKS, (m["id"], track))
    with lock:
        if os.path.exists(out):
            return out
        tmp = out + ".part.m4a"
        try:
            acodec = (m.get("acodec") or "").lower()
            can_copy = acodec in ("", "aac", "mp3", "alac")
            if can_copy:
                r = run([FFMPEG, "-v", "error", "-y", "-i", m["path"], "-map", f"0:a:{track}", "-vn", "-sn", "-dn",
                         "-c:a", "copy", "-movflags", "+faststart", tmp], timeout=900)
                if r.returncode == 0 and os.path.exists(tmp) and os.path.getsize(tmp) > 0:
                    os.replace(tmp, out)
                    return out
                if os.path.exists(tmp):
                    try:
                        os.remove(tmp)
                    except OSError:
                        pass
            r = run([FFMPEG, "-v", "error", "-y", "-i", m["path"], "-map", f"0:a:{track}", "-vn", "-sn", "-dn",
                     "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", tmp], timeout=900)
            if r.returncode == 0 and os.path.exists(tmp):
                os.replace(tmp, out)
                return out
            return None
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass


def detect_silence(path, noise_db=-35.0, min_dur=0.6, duration=None, track=0):
    """FFmpeg silencedetect ile sessiz aralıkları tespit eder."""
    noise_db = max(-80.0, min(-5.0, float(noise_db)))
    min_dur = max(0.1, min(30.0, float(min_dur)))
    track = max(0, int(track or 0))
    args = [FFMPEG, "-hide_banner", "-i", path, "-vn", "-map", f"0:a:{track}",
            "-af", f"silencedetect=noise={num(noise_db)}dB:d={num(min_dur)}", "-f", "null", "-"]
    r = run(args, timeout=180)
    if r.returncode != 0 and "silence_start" not in r.stderr:
        raise ValueError("Sessizlik tespiti başarısız: ses akışı okunamadı.")
    segments = []
    cur_start = None
    for line in r.stderr.splitlines():
        ms = re.search(r"silence_start:\s*([-0-9.]+)", line)
        if ms:
            cur_start = max(0.0, float(ms.group(1)))
            continue
        me = re.search(r"silence_end:\s*([-0-9.]+)\s*\|\s*silence_duration:\s*([-0-9.]+)", line)
        if me:
            end = float(me.group(1))
            dur = float(me.group(2))
            start = cur_start if cur_start is not None else max(0.0, end - dur)
            if end > start:
                segments.append({"start": round(start, 3), "end": round(end, 3), "duration": round(end - start, 3)})
            cur_start = None
    if cur_start is not None and duration and duration > cur_start:
        segments.append({"start": round(cur_start, 3), "end": round(duration, 3),
                         "duration": round(duration - cur_start, 3)})
    return segments


def extract_snapshot(path, timestamp, out_path, fx=None):
    """Belirtilen kaynak zamanındaki kareyi yüksek kaliteli PNG olarak kaydeder."""
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    ts = max(0.0, float(timestamp or 0))
    vf_parts = build_fx_vf(fx)
    args = [FFMPEG, "-y", "-v", "error", "-ss", f"{ts:.3f}", "-i", path, "-frames:v", "1"]
    if vf_parts:
        args += ["-vf", ",".join(vf_parts)]
    args.append(out_path)
    r = run(args, timeout=30)
    if r.returncode != 0 or not os.path.isfile(out_path):
        raise ValueError("Kare yakalanamadı: " + (r.stderr or "").strip()[:200])
    return {"out": out_path, "size": os.path.getsize(out_path)}


def cache_files(dirs=(CACHE,)):
    out = []
    for d in dirs:
        for f in os.listdir(d):
            fp = os.path.join(d, f)
            try:
                if os.path.isfile(fp):
                    st = os.stat(fp)
                    out.append((st.st_mtime, st.st_size, fp))
            except OSError:
                pass
    return out


def cache_size():
    return sum(s for _, s, _ in cache_files())


def cleanup_cache():
    now = time.time()
    files = sorted(cache_files())
    total = sum(s for _, s, _ in files)
    for mt, sz, fp in files:
        if now - mt > 7 * 86400 or total > CACHE_LIMIT:
            try:
                os.remove(fp)
                total -= sz
            except OSError:
                pass
    for mt, sz, fp in cache_files((UPLOADS,)):
        if now - mt > 30 * 86400:
            try:
                os.remove(fp)
            except OSError:
                pass
