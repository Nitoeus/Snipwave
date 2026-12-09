"""Snipwave v2 FFmpeg filtre zincirleri, kodlama, geçişler, katmanlar ve dışa aktarma kuyruğu."""
import os
import secrets
import shutil
import subprocess
import tempfile
import threading
import time

from backend.config import CACHE, FFMPEG, NOWIN, log
from backend.media import (
    CAPS, MEDIA, MEDIA_LOCK, build_fx_vf, default_out_dir, forget_media,
    num, parse_fx, proxy_path, unique_path,
)

# ----------------------------------------------------------------- jobs
JOBS = {}
JOBS_LOCK = threading.Lock()
EXPORT_START_LOCK = threading.Lock()


def get_job(jid):
    with JOBS_LOCK:
        return JOBS.get(jid)


def list_jobs():
    with JOBS_LOCK:
        return list(JOBS.values())


def prune_jobs(max_age=3600):
    cutoff = time.time() - max_age
    with JOBS_LOCK:
        stale = [k for k, j in JOBS.items() if j.state != "running" and j.started < cutoff]
        for k in stale:
            del JOBS[k]


def start_export_job(out, source_paths=()):
    """Aktif export yoksa atomik olarak yeni export Job oluşturur."""
    with EXPORT_START_LOCK:
        prune_jobs()
        if any(j.kind == "export" and j.state == "running" for j in list_jobs()):
            raise ValueError("Zaten devam eden bir dışa aktarma var.")
        job = Job("export")
        job.out = out
        job.source_paths = set(source_paths)
        return job


class Job:
    def __init__(self, kind):
        self.id = secrets.token_hex(6)
        self.kind = kind
        self.state = "running"
        self.percent = 0.0
        self.speed = None
        self.eta = None
        self.error = None
        self.out = None
        self.outSize = None
        self.proc = None
        self.cancelled = False
        self.started_ffmpeg = False
        self.started = time.time()
        self.label = ""
        self.source_paths = set()
        with JOBS_LOCK:
            JOBS[self.id] = self

    def to_json(self):
        d = {k: getattr(self, k) for k in
             ("id", "kind", "state", "percent", "speed", "eta", "error", "out", "outSize", "label")}
        d["sourcePaths"] = sorted(self.source_paths)
        return d


def run_ffmpeg(job, args, total, base=0.0, span=1.0):
    """FFmpeg'i çalıştırır, -progress çıktısından yüzdeyi günceller."""
    if job.cancelled:
        raise RuntimeError("İptal edildi")
    job.started_ffmpeg = True
    args = [args[0], "-hide_banner", "-nostats", "-progress", "pipe:1", "-loglevel", "error"] + args[1:]
    log("run:", subprocess.list2cmdline(args))
    proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                            encoding="utf-8", errors="replace", creationflags=NOWIN)
    job.proc = proc
    err_tail = []

    def read_err():
        for line in proc.stderr:
            err_tail.append(line.rstrip())
            del err_tail[:-25]

    t = threading.Thread(target=read_err, daemon=True)
    t.start()
    for line in proc.stdout:
        line = line.strip()
        if line.startswith("out_time_us=") or line.startswith("out_time_ms="):
            try:
                sec = int(line.split("=")[1]) / 1e6
                frac = max(0.0, min(1.0, sec / total)) if total > 0 else 0
                job.percent = round((base + span * frac) * 100, 1)
                el = time.time() - job.started
                if job.percent > 1:
                    job.eta = round(el * (100 - job.percent) / job.percent)
            except ValueError:
                pass
        elif line.startswith("speed="):
            v = line.split("=")[1].strip()
            job.speed = None if v in ("N/A", "") else v
    proc.wait()
    t.join(timeout=2)
    try:
        proc.stdout.close()
        proc.stderr.close()
    except Exception:
        pass
    if job.cancelled:
        raise RuntimeError("İptal edildi")
    if proc.returncode != 0:
        msg = "\n".join(err_tail[-8:]) or f"FFmpeg hata kodu {proc.returncode}"
        raise RuntimeError(msg)


# ----------------------------------------------------------------- export models
CRF = {"max": 16, "high": 19, "mid": 23, "low": 27, "min": 31}
X264_PRESET = {"fast": "veryfast", "med": "medium", "slow": "slow"}
NV_PRESET = {"fast": "p2", "med": "p5", "slow": "p7"}
QSV_PRESET = {"fast": "veryfast", "med": "medium", "slow": "veryslow"}
AMF_QUALITY = {"fast": "speed", "med": "balanced", "slow": "quality"}
VALID_TRANSITIONS = {"none", "fade", "fadeblack", "slideleft", "slideright", "wipeleft", "dissolve", "circleopen"}


def even(v):
    return max(2, int(round(v / 2.0)) * 2)


def _ff_esc(path):
    """Windows dosya yolunu FFmpeg filtre dizesi için güvenli biçime çevirir."""
    return path.replace("\\", "/").replace(":", "\\:").replace("'", "\\'")


def _pick_font():
    if os.name == "nt":
        for name in ("segoeui.ttf", "arial.ttf", "tahoma.ttf"):
            p = os.path.join(os.environ.get("WINDIR", "C:\\Windows"), "Fonts", name)
            if os.path.isfile(p):
                return p
    return ""


class Clip:
    def __init__(self, d):
        with MEDIA_LOCK:
            self.m = MEDIA.get(d.get("id"))
        if not self.m:
            raise ValueError("Timeline'daki bir video bulunamadı, projeyi yeniden açın.")
        dur = self.m["duration"]
        self.inp = max(0.0, min(float(d.get("in", 0)), dur))
        self.out = max(self.inp, min(float(d.get("out", dur)), dur))
        self.speed = max(0.1, min(float(d.get("speed", 1) or 1), 16.0))
        self.volume = max(0.0, min(float(d.get("volume", 1)), 4.0))
        if self.m.get("isAudio"):
            raise ValueError("Video şeridinde sadece ses dosyası olamaz: " + self.m["name"])
        self.mute = bool(d.get("mute")) or bool(d.get("detached"))
        self.afi = max(0.0, float(d.get("afi", 0) or 0))
        self.afo = max(0.0, float(d.get("afo", 0) or 0))
        self.denoise = bool(d.get("denoise"))
        self.compress = bool(d.get("compress"))
        self.gate = bool(d.get("gate"))
        self.gate_db = max(-70.0, min(-10.0, float(d.get("gateDb", -38) if d.get("gateDb") is not None else -38)))
        k0 = d.get("k0") or {}
        k1 = d.get("k1")
        self.k0 = (float(k0.get("z", 1)), float(k0.get("cx", .5)), float(k0.get("cy", .5)))
        self.k1 = (float(k1.get("z", 1)), float(k1.get("cx", .5)), float(k1.get("cy", .5))) if k1 else None
        if self.k1 and all(abs(a - b) < 1e-4 for a, b in zip(self.k0, self.k1)):
            self.k1 = None
        self.ease = bool(d.get("ease", True))
        self.fx = parse_fx(d.get("fx"))
        tr = d.get("trans") or {}
        tt = str(tr.get("type") or "none")
        self.trans_type = tt if tt in VALID_TRANSITIONS else "none"
        self.trans_dur = max(0.0, min(float(tr.get("dur", 0.5) or 0), 3.0))
        if self.out - self.inp < 0.02:
            raise ValueError("Çok kısa bir klip var.")

    @property
    def src_len(self):
        return self.out - self.inp

    @property
    def dur(self):
        return self.src_len / self.speed

    @property
    def has_fx(self):
        return bool(build_fx_vf(self.fx))

    @property
    def has_trans(self):
        return self.trans_type != "none" and self.trans_dur >= 0.05

    @property
    def identity(self):
        z, cx, cy = self.k0
        return (self.k1 is None and abs(z - 1) < 1e-4 and abs(cx - .5) < 1e-4
                and abs(cy - .5) < 1e-4 and not self.has_fx)

    @property
    def plain(self):
        return (self.identity and abs(self.speed - 1) < 1e-4 and abs(self.volume - 1) < 1e-4
                and not self.mute and not self.afi and not self.afo
                and not self.denoise and not self.compress and not self.gate
                and not self.has_trans)


class AClip:
    """Ses şeridindeki bağımsız klip (ayrılmış ses ya da müzik)."""

    def __init__(self, d):
        with MEDIA_LOCK:
            self.m = MEDIA.get(d.get("id"))
        if not self.m:
            raise ValueError("Ses şeridindeki bir dosya bulunamadı, projeyi yeniden açın.")
        if not self.m["hasAudio"]:
            raise ValueError("Ses şeridindeki dosyada ses yok: " + self.m["name"])
        dur = self.m["duration"]
        self.inp = max(0.0, min(float(d.get("in", 0)), dur))
        self.out = max(self.inp, min(float(d.get("out", dur)), dur))
        self.speed = max(0.1, min(float(d.get("speed", 1) or 1), 16.0))
        self.start = max(0.0, float(d.get("start", 0)))
        self.volume = max(0.0, min(float(d.get("volume", 1)), 4.0))
        self.mute = bool(d.get("mute"))
        self.fade_in = max(0.0, float(d.get("fadeIn", 0) or 0))
        self.fade_out = max(0.0, float(d.get("fadeOut", 0) or 0))
        self.denoise = bool(d.get("denoise"))
        self.compress = bool(d.get("compress"))
        self.gate = bool(d.get("gate"))
        self.gate_db = max(-70.0, min(-10.0, float(d.get("gateDb", -38) if d.get("gateDb") is not None else -38)))
        self.duck = bool(d.get("duck"))
        self.track = max(0, min(int(d.get("track", 0) or 0), max(0, int(self.m.get("audioTracks") or 1) - 1)))

    @property
    def src_len(self):
        return self.out - self.inp

    @property
    def dur(self):
        return self.src_len / self.speed

    @property
    def audible(self):
        return not self.mute and self.volume > 0 and self.src_len > 0.02


def atempo_chain(s):
    parts = []
    while s > 2.0 + 1e-9:
        parts.append("atempo=2")
        s /= 2.0
    while s < 0.5 - 1e-9:
        parts.append("atempo=0.5")
        s /= 0.5
    if abs(s - 1) > 1e-4:
        parts.append(f"atempo={num(s)}")
    return parts


def _audio_fx_parts(obj):
    parts = []
    if getattr(obj, "gate", False):
        thr = 10.0 ** (float(getattr(obj, "gate_db", -38.0)) / 20.0)
        parts.append(f"agate=threshold={num(thr)}:ratio=12:attack=8:release=180:range=0.0001:makeup=1")
    if obj.denoise:
        parts.append("afftdn=nf=-25")
    if obj.compress:
        parts.append("acompressor=threshold=-20dB:ratio=4:attack=5:release=100:makeup=2")
    return parts


def aclip_chain(idx, a, total):
    D = min(a.dur, max(0.03, total - a.start))
    fi = max(min(a.fade_in / a.speed, D / 2), 0.012)
    fo = max(min(a.fade_out / a.speed, D / 2), 0.012)
    parts = ["asetpts=PTS-STARTPTS"] + atempo_chain(a.speed) + _audio_fx_parts(a)
    if abs(a.volume - 1) > 1e-4:
        parts.append(f"volume={num(a.volume)}")
    parts += ["aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=stereo",
              f"atrim=duration={num(D)}"]
    parts += [f"afade=t=in:st=0:d={num(fi)}:curve=qsin",
              f"afade=t=out:st={num(max(0, D - fo))}:d={num(fo)}:curve=qsin"]
    ms = int(round(a.start * 1000))
    if ms > 0:
        parts.append(f"adelay={ms}:all=1")
    return f"[{idx}:a:{a.track}]{','.join(parts)}[x{idx}]"


def normalize_chain(fc, amap, o):
    if not o.get("normalize"):
        return amap
    fc.append(f"{amap}loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,"
              f"aformat=sample_fmts=fltp:channel_layouts=stereo[anorm]")
    return "[anorm]"


def video_chain(i, c, W, H, F, bg):
    """i. klip için video filtre zinciri; [v{i}] etiketli çıktı üretir."""
    m = c.m
    w, h = m["width"], m["height"]
    D = c.dur
    fx_parts = build_fx_vf(c.fx)
    if c.fx["rotate"] in (90, 270):
        w, h = h, w
    head_parts = [f"[{i}:v:0]setpts=(PTS-STARTPTS)/{num(c.speed)}", f"fps={num(F)}",
                  f"trim=duration={num(D)}", "setpts=PTS-STARTPTS"]
    head_parts += fx_parts
    head = ",".join(head_parts)
    tail = f"setsar=1,format=yuv420p,settb=AVTB[v{i}]"
    same_aspect = abs(w / h - W / H) < 0.01
    zoom_identity = (c.k1 is None and abs(c.k0[0] - 1) < 1e-4
                     and abs(c.k0[1] - .5) < 1e-4 and abs(c.k0[2] - .5) < 1e-4)
    if zoom_identity and (same_aspect or bg == "black"):
        if same_aspect:
            return [f"{head},scale={W}:{H}:flags=lanczos,{tail}"]
        return [f"{head},scale={W}:{H}:force_original_aspect_ratio=decrease:flags=lanczos,"
                f"pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:black,{tail}"]

    s0 = min(W / w, H / h)
    z0, cx0, cy0 = c.k0
    if c.k1:
        z1, cx1, cy1 = c.k1
        P = f"clip(t/{num(D)},0,1)"
        E = f"if(lt({P},0.5),2*{P}*{P},1-pow(-2*{P}+2,2)/2)" if c.ease else P
        Z = f"({num(z0)}+({num(z1 - z0)})*{E})"
        CX = f"({num(cx0)}+({num(cx1 - cx0)})*{E})"
        CY = f"({num(cy0)}+({num(cy1 - cy0)})*{E})"
        DW = f"({num(w * s0)}*{Z})"
        DH = f"({num(h * s0)}*{Z})"
        X = f"if(gte({DW},{W}),clip({W}/2-{CX}*{DW},{W}-{DW},0),({W}-{DW})/2)"
        Y = f"if(gte({DH},{H}),clip({H}/2-{CY}*{DH},{H}-{DH},0),({H}-{DH})/2)"
        scale = f"scale=w='trunc({DW}/2)*2':h='trunc({DH}/2)*2':eval=frame:flags=bicubic"
        if bg == "blur":
            return [
                f"{head},split[fg{i}][bg{i}]",
                f"[bg{i}]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=20:3[bl{i}]",
                f"[fg{i}]{scale}[sc{i}]",
                f"[bl{i}][sc{i}]overlay=x='{X}':y='{Y}':eval=frame,{tail}",
            ]
        return [
            f"color=c=black:s={W}x{H}:r={num(F)}:d={num(D + 1)},format=yuv420p[bk{i}]",
            f"{head},{scale}[sc{i}]",
            f"[bk{i}][sc{i}]overlay=x='{X}':y='{Y}':eval=frame:shortest=1,{tail}",
        ]

    sw = max(2, even(w * s0 * z0))
    sh = max(2, even(h * s0 * z0))
    scale = f"scale={sw}:{sh}:flags=lanczos"
    ox = int(round(max(W - sw, min(0.0, W / 2 - cx0 * sw)))) if sw >= W else int(round((W - sw) / 2))
    oy = int(round(max(H - sh, min(0.0, H / 2 - cy0 * sh)))) if sh >= H else int(round((H - sh) / 2))
    if bg == "blur":
        return [
            f"{head},split[fg{i}][bg{i}]",
            f"[bg{i}]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=20:3[bl{i}]",
            f"[fg{i}]{scale}[sc{i}]",
            f"[bl{i}][sc{i}]overlay=x={ox}:y={oy},{tail}",
        ]
    crop_x = max(0, min(sw - W, -ox)) if sw >= W else 0
    crop_y = max(0, min(sh - H, -oy)) if sh >= H else 0
    pad_w = max(W, sw)
    pad_h = max(H, sh)
    return [f"{head},{scale},pad={pad_w}:{pad_h}:(ow-iw)/2:(oh-ih)/2:black,"
            f"crop={W}:{H}:{crop_x}:{crop_y},{tail}"]


def audio_chain(i, c):
    D = c.dur
    fmt = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"
    if c.m["hasAudio"] and not c.mute and c.volume > 0:
        parts = ["asetpts=PTS-STARTPTS"] + atempo_chain(c.speed) + _audio_fx_parts(c)
        if abs(c.volume - 1) > 1e-4:
            parts.append(f"volume={num(c.volume)}")
        parts += [fmt, f"atrim=duration={num(D)}"]
        fi = max(min(c.afi / c.speed, D / 2), 0.012)
        fo = max(min(c.afo / c.speed, D / 2), 0.012)
        parts.append(f"afade=t=in:st=0:d={num(fi)}:curve=qsin")
        parts.append(f"afade=t=out:st={num(max(0, D - fo))}:d={num(fo)}:curve=qsin")
        return f"[{i}:a:0]{','.join(parts)}[a{i}]"
    return f"anullsrc=r=48000:cl=stereo,atrim=duration={num(D)},{fmt}[a{i}]"


def _concat_or_xfade(fc, clips, use_audio):
    """Klipleri birleştirir; geçiş varsa xfade/acrossfade zinciri kurar."""
    n = len(clips)
    has_any_trans = n >= 2 and any(c.has_trans for c in clips[1:])
    if not has_any_trans:
        ins = "".join(f"[v{i}]" + (f"[a{i}]" if use_audio else "") for i in range(n))
        fc.append(f"{ins}concat=n={n}:v=1:a={1 if use_audio else 0}[cv]" + ("[ca]" if use_audio else ""))
        return "[cv]", "[ca]" if use_audio else None, sum(c.dur for c in clips)

    v_cur, a_cur = "[v0]", "[a0]"
    acc = clips[0].dur
    prev_td = 0.0
    for i in range(1, n):
        c = clips[i]
        avail_prev = max(0.05, clips[i - 1].dur - prev_td)
        td = min(c.trans_dur, acc * 0.45, avail_prev * 0.85, c.dur * 0.45)
        v_out = f"[vx{i}]" if i < n - 1 else "[cv]"
        a_out = f"[ax{i}]" if i < n - 1 else "[ca]"
        if c.has_trans and td >= 0.05:
            off = max(0.0, acc - td)
            fc.append(f"{v_cur}[v{i}]xfade=transition={c.trans_type}:duration={num(td)}:offset={num(off)}{v_out}")
            if use_audio:
                fc.append(f"{a_cur}[a{i}]acrossfade=d={num(td)}:c1=tri:c2=tri{a_out}")
            acc += c.dur - td
            prev_td = td
        else:
            fc.append(f"{v_cur}[v{i}]concat=n=2:v=1:a=0{v_out}")
            if use_audio:
                fc.append(f"{a_cur}[a{i}]concat=n=2:v=0:a=1{a_out}")
            acc += c.dur
            prev_td = 0.0
        v_cur, a_cur = v_out, a_out
    return "[cv]", "[ca]" if use_audio else None, acc


def _apply_audio_mix(fc, base_a, base_idx, aclips, total, o, has_video_base=True):
    """Ses şeritlerini, Auto-Ducking'i ve isteğe bağlı normalleştirmeyi uygular."""
    if not aclips:
        return normalize_chain(fc, base_a, o)
    duck_lbls, other_lbls = [], []
    for k, a in enumerate(aclips):
        idx = base_idx + k
        fc.append(aclip_chain(idx, a, total))
        (duck_lbls if a.duck else other_lbls).append(f"[x{idx}]")

    cur_base = base_a
    if duck_lbls and has_video_base:
        if len(duck_lbls) == 1:
            fc.append(f"{duck_lbls[0]}asplit=2[dkey_raw][dout]")
        else:
            fc.append(f"{''.join(duck_lbls)}amix=inputs={len(duck_lbls)}:duration=longest:dropout_transition=0:normalize=0,asplit=2[dkey_raw][dout]")
        fc.append(f"[dkey_raw]apad,atrim=duration={num(total)}[dkey]")
        fc.append(f"{cur_base}[dkey]sidechaincompress=threshold=0.04:ratio=6:attack=20:release=300[caduck]")
        cur_base = "[caduck]"
        mix_inputs = [cur_base, "[dout]"] + other_lbls
    else:
        mix_inputs = [cur_base] + duck_lbls + other_lbls

    fc.append(f"{''.join(mix_inputs)}amix=inputs={len(mix_inputs)}:duration=first:dropout_transition=0:normalize=0[amix]")
    return normalize_chain(fc, "[amix]", o)


def _apply_overlays_and_subs(args, fc, v_cur, W, H, o, tmpdir):
    """Metin, PNG filigran ve .srt altyazı katmanlarını video akışına ekler."""
    overlays = o.get("overlays") or []
    sub = o.get("subtitle") or {}
    if not overlays and not (sub and sub.get("path")):
        return v_cur
    if tmpdir is None:
        tmpdir = tempfile.mkdtemp(dir=CACHE)
    font = _pick_font()
    next_in = sum(1 for i, x in enumerate(args) if x == "-i")

    for k, ov in enumerate(overlays):
        kind = ov.get("kind")
        st = ov.get("start")
        en = ov.get("end")
        en_expr = ""
        if st is not None and en is not None and float(en) > float(st):
            en_expr = f":enable='between(t,{num(float(st))},{num(float(en))})'"
        x_frac = max(0.0, min(1.0, float(ov.get("x", 0.5) if ov.get("x") is not None else 0.5)))
        y_frac = max(0.0, min(1.0, float(ov.get("y", 0.85) if ov.get("y") is not None else 0.85)))

        if kind == "text":
            txt = str(ov.get("text") or "").strip()
            if not txt:
                continue
            txt_path = os.path.join(tmpdir, f"ov_{k}.txt")
            with open(txt_path, "w", encoding="utf-8") as f:
                f.write(txt)
            fs = max(12, min(200, int(ov.get("size", 42) or 42)))
            col = str(ov.get("color") or "#ffffff")
            if not col.startswith("#") or len(col) not in (4, 7):
                col = "white"
            box_expr = ":box=1:boxcolor=black@0.55:boxborderw=10" if ov.get("bg", True) else ""
            font_expr = f"fontfile='{_ff_esc(font)}':" if font else ""
            out_lbl = f"[vov{k}]"
            fc.append(
                f"{v_cur}drawtext={font_expr}textfile='{_ff_esc(txt_path)}':"
                f"fontsize={fs}:fontcolor={col}:x=(w-text_w)*{num(x_frac)}:y=(h-text_h)*{num(y_frac)}"
                f"{box_expr}{en_expr}{out_lbl}"
            )
            v_cur = out_lbl
        elif kind == "image":
            img_path = ov.get("path") or ""
            if not os.path.isfile(img_path):
                continue
            args += ["-i", img_path]
            in_idx = next_in
            next_in += 1
            sc = max(0.05, min(1.0, float(ov.get("scale", 0.18) or 0.18)))
            op = max(0.05, min(1.0, float(ov.get("opacity", 0.85) if ov.get("opacity") is not None else 0.85)))
            fc.append(f"[{in_idx}:v]scale=w='max(16,trunc({W}*{num(sc)}/2)*2)':h=-2,format=rgba,"
                      f"colorchannelmixer=aa={num(op)}[ovimg{k}]")
            out_lbl = f"[vov{k}]"
            fc.append(f"{v_cur}[ovimg{k}]overlay=x=(W-w)*{num(x_frac)}:y=(H-h)*{num(y_frac)}{en_expr}{out_lbl}")
            v_cur = out_lbl

    sub_path = sub.get("path") if isinstance(sub, dict) else None
    if sub_path and os.path.isfile(sub_path):
        ext = os.path.splitext(sub_path)[1].lower() or ".srt"
        sub_copy = os.path.join(tmpdir, "subs" + ext)
        shutil.copy2(sub_path, sub_copy)
        out_lbl = "[vsub]"
        if ext in (".ass", ".ssa"):
            fc.append(f"{v_cur}subtitles='{_ff_esc(sub_copy)}'{out_lbl}")
        else:
            fs = max(12, min(48, int(sub.get("fontSize") or 22)))
            fc.append(f"{v_cur}subtitles='{_ff_esc(sub_copy)}':force_style='FontName=Segoe UI,FontSize={fs}'{out_lbl}")
        v_cur = out_lbl
    return v_cur


def _build_video_pipeline(clips, W, H, base_fps, o, aclips, tmpdir, is_gif=False, is_webp=False):
    total_raw = sum(c.dur for c in clips)
    aclips = [a for a in aclips if a.audible and a.start < total_raw - 0.02] if not (is_gif or is_webp) else []
    use_audio = (not is_gif and not is_webp and bool(o.get("audio", True))
                 and (any(c.m["hasAudio"] and not c.mute for c in clips) or bool(aclips)))
    target_fps = float(o.get("fps") or 0) or (15.0 if is_gif else base_fps)
    if is_gif and not o.get("fps"):
        target_fps = min(15.0, base_fps)
    mode = o.get("fpsMode", "dup")
    interp = target_fps > base_fps + 0.5 and mode in ("blend", "smooth")
    F = base_fps if interp else target_fps

    args = [FFMPEG, "-y"]
    for c in clips:
        args += ["-ss", f"{c.inp:.3f}", "-t", f"{c.src_len:.3f}", "-i", c.m["path"]]
    if use_audio:
        for a in aclips:
            args += ["-ss", f"{a.inp:.3f}", "-t", f"{a.src_len:.3f}", "-i", a.m["path"]]

    fc = []
    bg = o.get("bg", "black")
    for i, c in enumerate(clips):
        fc += video_chain(i, c, W, H, F, bg)
        if use_audio:
            fc.append(audio_chain(i, c))

    v_cur, a_cur, total = _concat_or_xfade(fc, clips, use_audio)
    post = ""
    if interp and mode == "smooth":
        post = f",minterpolate=fps={num(target_fps)}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1"
    elif interp:
        post = f",framerate=fps={num(target_fps)}"

    codec = o.get("codec", "h264")
    encoder = o.get("encoder", "cpu")
    supported_gpu = CAPS["hevcGpu"] if codec == "hevc" else CAPS["gpu"]
    if encoder not in supported_gpu:
        encoder = "cpu"
    fmt = "nv12" if (encoder == "qsv" and not is_gif and not is_webp) else "yuv420p"

    if post:
        fc.append(f"{v_cur}null{post}[vpost]")
        v_cur = "[vpost]"

    v_cur = _apply_overlays_and_subs(args, fc, v_cur, W, H, o, tmpdir)

    if is_gif:
        fc.append(f"{v_cur}split[gs0][gs1];[gs0]palettegen=stats_mode=diff[gpal];"
                  f"[gs1][gpal]paletteuse=dither=bayer:bayer_scale=3[vout]")
    else:
        fc.append(f"{v_cur}format={fmt}[vout]")

    amap = None
    if use_audio:
        amap = _apply_audio_mix(fc, a_cur, len(clips), aclips, total, o, has_video_base=True)

    return args, fc, total, use_audio, amap, codec, encoder


def build_gif_webp_args(clips, W, H, base_fps, o, out, tmpdir=None):
    ct = (o.get("container") or "").lower()
    is_gif = ct == "gif"
    is_webp = ct == "webp"
    args, fc, total, _, _, _, _ = _build_video_pipeline(clips, W, H, base_fps, o, (), tmpdir, is_gif=is_gif, is_webp=is_webp)
    args += ["-filter_complex", ";".join(fc), "-map", "[vout]", "-an"]
    if is_gif:
        args += ["-loop", "0", "-f", "gif"]
    else:
        q_map = {"max": 92, "high": 82, "mid": 72, "low": 58, "min": 45}
        qv = q_map.get(o.get("quality", "high"), 80)
        args += ["-c:v", "libwebp", "-lossless", "0", "-compression_level", "4",
                 "-q:v", str(qv), "-loop", "0", "-preset", "default"]
    args.append(out)
    return args, total


def build_encode_args(clips, W, H, base_fps, o, out, aclips=(), tmpdir=None):
    abr = int(o.get("abr", 192))
    args, fc, total, use_audio, amap, codec, encoder = _build_video_pipeline(
        clips, W, H, base_fps, o, aclips, tmpdir, is_gif=False, is_webp=False
    )
    args += ["-filter_complex", ";".join(fc), "-map", "[vout]"]
    if use_audio and amap:
        args += ["-map", amap, "-c:a", "aac", "-b:a", f"{abr}k"]
    else:
        args += ["-an"]

    q = o.get("quality", "high")
    crf = CRF.get(q, 19) + (3 if codec == "hevc" else 0)
    speed = o.get("speed", "med")
    target = float(o.get("targetMB") or 0)
    vk = None
    if target > 0:
        vk = int((target * 8192 / max(total, 0.1) - (abr if use_audio else 0)) * 0.90)
        vk = max(vk, 150)

    if encoder == "cpu":
        lib = "libx265" if codec == "hevc" else "libx264"
        args += ["-c:v", lib, "-preset", X264_PRESET.get(speed, "medium")]
        if vk:
            args += ["-b:v", f"{vk}k", "-maxrate", f"{vk}k", "-bufsize", f"{vk * 2}k"]
        else:
            args += ["-crf", str(crf)]
        if lib == "libx265":
            args += ["-x265-params", "log-level=error"]
    else:
        lib = ("hevc_" if codec == "hevc" else "h264_") + encoder
        args += ["-c:v", lib]
        if encoder == "nvenc":
            args += ["-preset", NV_PRESET.get(speed, "p5")]
            if vk:
                args += ["-rc", "vbr", "-b:v", f"{vk}k", "-maxrate", f"{vk}k", "-bufsize", f"{vk * 2}k"]
            else:
                args += ["-rc", "vbr", "-cq", str(crf + 2), "-b:v", "0"]
        elif encoder == "qsv":
            args += ["-preset", QSV_PRESET.get(speed, "medium")]
            if vk:
                args += ["-b:v", f"{vk}k", "-maxrate", f"{vk}k"]
            else:
                args += ["-global_quality", str(crf + 2)]
        else:
            args += ["-quality", AMF_QUALITY.get(speed, "balanced")]
            if vk:
                args += ["-rc", "vbr_peak", "-b:v", f"{vk}k", "-maxrate", f"{vk}k"]
            else:
                args += ["-rc", "cqp", "-qp_i", str(crf + 2), "-qp_p", str(crf + 4)]
    if codec == "hevc" and out.lower().endswith((".mp4", ".mov")):
        args += ["-tag:v", "hvc1"]
    if out.lower().endswith((".mp4", ".mov")):
        args += ["-movflags", "+faststart"]
    args += [out]
    return args, total


def build_audio_args(clips, aclips, o, out):
    if clips:
        total = sum(c.dur for c in clips)
    else:
        total = max((a.start + a.dur for a in aclips), default=0)
    if total <= 0.02:
        raise ValueError("Dışa aktarılacak ses yok.")
    aclips = [a for a in aclips if a.audible and a.start < total - 0.02]
    args = [FFMPEG, "-y"]
    fc = []
    for c in clips:
        args += ["-ss", f"{c.inp:.3f}", "-t", f"{c.src_len:.3f}", "-i", c.m["path"]]
    for a in aclips:
        args += ["-ss", f"{a.inp:.3f}", "-t", f"{a.src_len:.3f}", "-i", a.m["path"]]
    n = len(clips)
    fmt = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"
    if clips:
        for i, c in enumerate(clips):
            fc.append(audio_chain(i, c))
        fc.append("".join(f"[a{i}]" for i in range(n)) + f"concat=n={n}:v=0:a=1[ca]")
    else:
        fc.append(f"anullsrc=r=48000:cl=stereo,atrim=duration={num(total)},{fmt}[ca]")
    amap = _apply_audio_mix(fc, "[ca]", n, aclips, total, o, has_video_base=bool(clips))
    args += ["-filter_complex", ";".join(fc), "-map", amap, "-vn"]
    ct = o.get("container", "mp3")
    abr = int(o.get("abr", 192))
    if ct == "wav":
        args += ["-c:a", "pcm_s16le"]
    elif ct == "m4a":
        args += ["-c:a", "aac", "-b:a", f"{abr}k", "-movflags", "+faststart"]
    else:
        args += ["-c:a", "libmp3lame", "-b:a", f"{abr}k"]
    args += [out]
    return args, total


def check_copy(clips, W, H, o=None):
    first = clips[0].m
    for c in clips:
        if not c.plain:
            raise ValueError("⚡ Anında kes modunda zoom, renk, döndürme, geçiş, hız veya ses efektleri uygulanamaz. "
                             "Efektli klipler için başka bir ön ayar seçin.")
        fmt = lambda m: (m["vcodec"], m["width"], m["height"], m["hasAudio"], m.get("acodec"), m.get("audioTracks"))
        if fmt(c.m) != fmt(first):
            raise ValueError("⚡ Anında kes, sadece aynı formattaki (kodek/çözünürlük) klipleri birleştirebilir.")
    if (W, H) != (first["width"], first["height"]):
        raise ValueError("⚡ Anında kes modunda oran 'Orijinal' olmalı.")
    if o and (o.get("overlays") or (o.get("subtitle") and o["subtitle"].get("path"))):
        raise ValueError("⚡ Anında kes modunda metin, filigran veya altyazı gömülemez.")


def export_worker(job, clips, W, H, base_fps, o, out, aclips=()):
    tmpdir = None
    try:
        needs_tmp = bool(o.get("overlays") or (o.get("subtitle") and o["subtitle"].get("path"))
                         or (o.get("codec") == "copy" and len(clips) > 1))
        if needs_tmp:
            tmpdir = tempfile.mkdtemp(dir=CACHE)
        ct = (o.get("container") or "").lower()
        if o.get("codec") == "copy":
            total = sum(c.dur for c in clips)
            amap = ["-map", "0:a?"] if o.get("audio", True) else ["-an"]

            def cut(c, dest, base, span):
                run_ffmpeg(job, [FFMPEG, "-y", "-ss", f"{c.inp:.3f}", "-i", c.m["path"], "-t", f"{c.src_len:.3f}",
                                 "-map", "0:v:0", *amap, "-c", "copy", "-avoid_negative_ts", "make_zero", dest],
                           c.src_len, base, span)

            if len(clips) == 1:
                cut(clips[0], out, 0, 1)
            else:
                ext = os.path.splitext(out)[1] or ".mp4"
                parts, done = [], 0.0
                for i, c in enumerate(clips):
                    p = os.path.join(tmpdir, f"p{i}{ext}")
                    job.label = f"Parça {i + 1}/{len(clips)}"
                    cut(c, p, done / total * 0.9, c.dur / total * 0.9)
                    done += c.dur
                    parts.append(p)
                lst = os.path.join(tmpdir, "list.txt")
                with open(lst, "w", encoding="utf-8") as f:
                    for p in parts:
                        f.write("file '" + p.replace("\\", "/").replace("'", "'\\''") + "'\n")
                job.label = "Birleştiriliyor"
                run_ffmpeg(job, [FFMPEG, "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", out],
                           total, base=0.9, span=0.1)
        elif o.get("audioOnly"):
            args, total = build_audio_args(clips, aclips, o, out)
            run_ffmpeg(job, args, total)
        elif ct in ("gif", "webp"):
            args, total = build_gif_webp_args(clips, W, H, base_fps, o, out, tmpdir=tmpdir)
            run_ffmpeg(job, args, total)
        else:
            args, total = build_encode_args(clips, W, H, base_fps, o, out, aclips, tmpdir=tmpdir)
            run_ffmpeg(job, args, total)
        job.percent = 100.0
        job.out = out
        job.outSize = os.path.getsize(out) if os.path.exists(out) else None
        job.state = "done"
    except Exception as ex:
        job.state = "cancelled" if job.cancelled else "error"
        job.error = str(ex)
        log("export error:", ex)
        if getattr(job, "started_ffmpeg", False) and os.path.exists(out):
            try:
                os.remove(out)
            except OSError:
                pass
    finally:
        if tmpdir:
            shutil.rmtree(tmpdir, ignore_errors=True)
        process_pending_deletes()


def proxy_worker(job, m):
    out = proxy_path(m["id"])
    tmp = out + ".part.mp4"
    try:
        if not os.path.exists(out):
            scale = "scale=-2:540" if m["width"] >= m["height"] else "scale=540:-2"
            args = [FFMPEG, "-y", "-i", m["path"], "-map", "0:v:0", "-map", "0:a:0?", "-vf", scale + ",format=yuv420p",
                    "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28", "-g", "15",
                    "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", tmp]
            run_ffmpeg(job, args, m["duration"])
            os.replace(tmp, out)
        job.state = "done"
        job.percent = 100
    except Exception as ex:
        job.state = "error"
        job.error = str(ex)
        if os.path.exists(tmp):
            os.remove(tmp)


def collect_source_paths(clips, aclips, o):
    """Dışa aktarmada kullanılan tüm kaynak dosya yollarını normalize edilmiş küme olarak döner."""
    paths = set()
    for c in [*clips, *aclips]:
        p = c.m.get("path")
        if p:
            paths.add(os.path.normcase(os.path.abspath(p)))
    for ov in (o or {}).get("overlays") or []:
        if ov.get("kind") == "image" and ov.get("path"):
            paths.add(os.path.normcase(os.path.abspath(ov["path"])))
    sub = (o or {}).get("subtitle")
    if isinstance(sub, dict) and sub.get("path"):
        paths.add(os.path.normcase(os.path.abspath(sub["path"])))
    return paths


def send_to_recycle_bin(path):
    """Dosyayı Windows Geri Dönüşüm Kutusu'na taşır (kısa kilitlenmeler için yeniden dener)."""
    path = os.path.abspath(path)
    script = ("Add-Type -AssemblyName Microsoft.VisualBasic; "
              "[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:KLIP_FILE, 'OnlyErrorDialogs', 'SendToRecycleBin')")
    err = ""
    for _ in range(4):
        r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
                           capture_output=True, text=True, env=dict(os.environ, KLIP_FILE=path),
                           creationflags=NOWIN, timeout=30)
        if not os.path.exists(path):
            return
        err = (r.stderr or "").strip()
        time.sleep(0.6)
    if os.path.exists(path):
        raise ValueError("Dosya silinemedi (başka bir program kullanıyor olabilir).\n" + err[:300])


# ----------------------------------------------------------------- deferred deletion
PENDING_DELETES = {}
PENDING_DELETES_LOCK = threading.Lock()


def active_export_paths():
    """Çalışan veya kuyrukta bekleyen export'ların kullandığı tüm normalize yolları döner."""
    paths = set()
    for j in list_jobs():
        if j.kind == "export" and j.state == "running":
            paths |= set(j.source_paths)
    with EXPORT_QUEUE._lock:
        for it in EXPORT_QUEUE._items:
            if it["state"] in ("queued", "running"):
                if it.get("jobId"):
                    j = get_job(it["jobId"])
                    if j and j.state != "running":
                        continue
                paths |= set(it.get("source_paths") or ())
    return sorted(paths)


def is_path_in_active_export(path):
    norm = os.path.normcase(os.path.abspath(path))
    return norm in active_export_paths()


def schedule_pending_delete(path):
    abs_p = os.path.abspath(path)
    norm = os.path.normcase(abs_p)
    with PENDING_DELETES_LOCK:
        entry = {
            "path": abs_p,
            "name": os.path.basename(abs_p),
            "state": "waiting",
            "error": None,
            "queuedAt": time.time(),
        }
        PENDING_DELETES[norm] = entry
        return dict(entry)


def cancel_pending_delete(path):
    norm = os.path.normcase(os.path.abspath(path))
    with PENDING_DELETES_LOCK:
        it = PENDING_DELETES.get(norm)
        if it and it["state"] == "waiting":
            del PENDING_DELETES[norm]
            return True
    return False


def list_pending_deletes():
    with PENDING_DELETES_LOCK:
        return [dict(v) for v in PENDING_DELETES.values()]


def clear_finished_pending_deletes():
    with PENDING_DELETES_LOCK:
        done_keys = [k for k, v in PENDING_DELETES.items() if v["state"] in ("done", "error")]
        for k in done_keys:
            del PENDING_DELETES[k]


def process_pending_deletes():
    """Aktif dışa aktarmada artık kullanılmayan bekleyen silmeleri gerçekleştirir."""
    with PENDING_DELETES_LOCK:
        ready = [k for k, v in PENDING_DELETES.items()
                 if v["state"] == "waiting" and not is_path_in_active_export(v["path"])]
        for k in ready:
            PENDING_DELETES[k]["state"] = "deleting"
        targets = [(k, PENDING_DELETES[k]["path"]) for k in ready]

    for k, path in targets:
        try:
            forget_media(path)
            if os.path.exists(path):
                send_to_recycle_bin(path)
            with PENDING_DELETES_LOCK:
                if k in PENDING_DELETES:
                    PENDING_DELETES[k]["state"] = "done"
                    PENDING_DELETES[k]["error"] = None
        except Exception as ex:
            with PENDING_DELETES_LOCK:
                if k in PENDING_DELETES:
                    PENDING_DELETES[k]["state"] = "error"
                    PENDING_DELETES[k]["error"] = str(ex)


def prepare_export_params(body):
    """Export / Queue istek gövdesini doğrular ve (clips, W, H, base_fps, o, out, aclips) döner."""
    clips = [Clip(c) for c in body.get("clips", [])]
    aclips = [AClip(a) for a in body.get("aclips", []) or []]
    audio_only = bool(body.get("audioOnly"))
    if not clips and not (audio_only and aclips):
        raise ValueError("Timeline'da video yok.")
    W, H = even(int(body.get("W", 1920))), even(int(body.get("H", 1080)))
    base_fps = float(body.get("fps") or 30)
    o = dict(body.get("opts", {}))
    o["audioOnly"] = audio_only
    if audio_only:
        o["codec"] = "aac"
    out = body.get("out")
    if not out:
        out = unique_path(body.get("outDir") or default_out_dir(), body.get("name") or "klip.mp4")
    out = os.path.abspath(out)
    if any(os.path.abspath(c.m["path"]) == out for c in [*clips, *aclips]):
        raise ValueError("Çıkış dosyası kaynak videonun üzerine yazılamaz.")
    if o.get("codec") == "copy":
        if aclips:
            raise ValueError("⚡ Anında kes, ses şeridindeki klipleri birleştiremez. Başka bir ön ayar seçin.")
        check_copy(clips, W, H, o)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    return clips, W, H, base_fps, o, out, aclips


# ----------------------------------------------------------------- export queue
class ExportQueue:
    """Ardışık toplu dışa aktarma kuyruğu."""

    def __init__(self):
        self._lock = threading.Lock()
        self._items = []
        self._running = False

    def list(self):
        with self._lock:
            out = []
            for it in self._items:
                d = {
                    "id": it["id"],
                    "name": it["name"],
                    "presetName": it["presetName"],
                    "state": it["state"],
                    "percent": it["percent"],
                    "out": it["out"],
                    "outSize": it["outSize"],
                    "error": it["error"],
                    "jobId": it["jobId"],
                }
                if it["jobId"]:
                    j = get_job(it["jobId"])
                    if j:
                        d["percent"] = j.percent
                        d["speed"] = j.speed
                        d["eta"] = j.eta
                out.append(d)
            return out

    def add(self, bodies):
        if isinstance(bodies, dict):
            bodies = [bodies]
        added = []
        with self._lock:
            for b in bodies:
                # Doğrulamayı kuyruğa eklerken yapalım ki hatalı öğe hemen reddedilsin
                clips, _, _, _, o, _, aclips = prepare_export_params(b)
                item = {
                    "id": secrets.token_hex(5),
                    "name": b.get("name") or os.path.basename(b.get("out") or "klip.mp4"),
                    "presetName": b.get("presetName") or "",
                    "body": b,
                    "source_paths": collect_source_paths(clips, aclips, o),
                    "state": "queued",
                    "percent": 0.0,
                    "out": None,
                    "outSize": None,
                    "error": None,
                    "jobId": None,
                }
                self._items.append(item)
                added.append({"id": item["id"], "name": item["name"], "state": item["state"]})
            if not self._running and self._items:
                self._running = True
                threading.Thread(target=self._worker, daemon=True).start()
        return added

    def cancel(self, qid=None):
        with self._lock:
            for it in self._items:
                if qid in (None, "all", it["id"]):
                    if it["state"] == "queued":
                        it["state"] = "cancelled"
                    elif it["state"] == "running" and it["jobId"]:
                        j = get_job(it["jobId"])
                        if j and j.state == "running":
                            j.cancelled = True
                            if j.proc and j.proc.poll() is None:
                                j.proc.terminate()
        threading.Thread(target=process_pending_deletes, daemon=True).start()

    def clear(self):
        with self._lock:
            self._items = [it for it in self._items if it["state"] in ("queued", "running")]

    def _next_queued(self):
        with self._lock:
            for it in self._items:
                if it["state"] == "queued":
                    it["state"] = "running"
                    return it
            self._running = False
            return None

    def _worker(self):
        while True:
            it = self._next_queued()
            if not it:
                break
            try:
                clips, W, H, base_fps, o, out, aclips = prepare_export_params(it["body"])
                src_paths = collect_source_paths(clips, aclips, o)
                job = None
                while job is None:
                    with self._lock:
                        if it["state"] == "cancelled":
                            break
                    try:
                        job = start_export_job(out, src_paths)
                    except ValueError:
                        time.sleep(0.25)
                if job is None:
                    process_pending_deletes()
                    continue
                with self._lock:
                    it["jobId"] = job.id
                    it["out"] = out
                export_worker(job, clips, W, H, base_fps, o, out, aclips)
                with self._lock:
                    it["state"] = job.state
                    it["percent"] = job.percent
                    it["out"] = job.out
                    it["outSize"] = job.outSize
                    it["error"] = job.error
                process_pending_deletes()
            except Exception as ex:
                with self._lock:
                    it["state"] = "error"
                    it["error"] = str(ex)
                process_pending_deletes()


EXPORT_QUEUE = ExportQueue()
