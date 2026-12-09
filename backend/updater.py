"""Snipwave GitHub Releases otomatik güncelleme kontrolü, indirme ve uygulama."""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from backend.config import APP_DIR, APP_NAME, APP_VERSION, DATA_DIR, DESKTOP, GITHUB_REPO, NOWIN, log

UPDATES_DIR = os.path.join(DATA_DIR, "updates")
TRUSTED_HOSTS = {
    "github.com",
    "api.github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
}


def parse_version(ver):
    """'v1.2.3' veya '1.2.3-beta' dizgesini karşılaştırılabilir (major, minor, patch, pre) demetine çevirir."""
    s = str(ver or "").strip()
    if s.lower().startswith("v"):
        s = s[1:]
    main, _, pre = s.partition("-")
    nums = []
    for part in main.split("."):
        m = re.match(r"(\d+)", part.strip())
        nums.append(int(m.group(1)) if m else 0)
    while len(nums) < 3:
        nums.append(0)
    # Kararlı sürüm (pre="") ön-sürümden (pre="beta") daha yenidir
    return (nums[0], nums[1], nums[2], 1 if not pre else 0, pre.lower())


def is_newer(latest, current=APP_VERSION):
    return parse_version(latest) > parse_version(current)


def is_trusted_download_url(url):
    """Yalnızca HTTPS GitHub / GitHubusercontent indirme adreslerine izin verir."""
    try:
        u = urllib.parse.urlparse(str(url or ""))
    except Exception:
        return False
    if u.scheme != "https" or not u.hostname:
        return False
    host = u.hostname.lower()
    return host in TRUSTED_HOSTS or host.endswith(".githubusercontent.com")


def _http_open(url, timeout=15, headers=None):
    hdrs = {
        "User-Agent": f"{APP_NAME}/{APP_VERSION}",
        "Accept": "application/vnd.github+json",
    }
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, headers=hdrs)
    return urllib.request.urlopen(req, timeout=timeout)


def fetch_latest_release(repo=None, timeout=10):
    """GitHub Releases API üzerinden en son sürüm bilgisini çeker."""
    repo = repo or GITHUB_REPO
    url = f"https://api.github.com/repos/{repo}/releases/latest"
    with _http_open(url, timeout=timeout) as r:
        data = json.loads(r.read().decode("utf-8", errors="replace"))
    tag = str(data.get("tag_name") or "").strip()
    if not tag:
        raise ValueError("Sürüm etiketi okunamadı.")
    assets = data.get("assets") or []
    exe_asset = None
    sha_asset = None
    for a in assets:
        name = str(a.get("name") or "")
        low = name.lower()
        if low == "snipwave.exe":
            exe_asset = a
        elif low.endswith(".exe") and exe_asset is None:
            exe_asset = a
        elif low in ("sha256sums.txt", "checksums.txt"):
            sha_asset = a
    return {
        "tag": tag,
        "version": tag.lstrip("vV"),
        "name": str(data.get("name") or tag),
        "notes": str(data.get("body") or "").strip(),
        "releaseUrl": str(data.get("html_url") or f"https://github.com/{repo}/releases/latest"),
        "publishedAt": str(data.get("published_at") or ""),
        "assetName": str(exe_asset.get("name")) if exe_asset else None,
        "assetUrl": str(exe_asset.get("browser_download_url")) if exe_asset else None,
        "assetSize": int(exe_asset.get("size") or 0) if exe_asset else 0,
        "sha256Url": str(sha_asset.get("browser_download_url")) if sha_asset else None,
    }


def parse_sha256_sums(text, target_name):
    """SHA256SUMS.txt içinden hedef dosyanın beklenen SHA-256 özetini çıkarır."""
    want = os.path.basename(target_name or "").lower()
    for line in str(text or "").splitlines():
        m = re.match(r"^\s*([0-9a-fA-F]{64})\s+\*?(.+?)\s*$", line)
        if m and os.path.basename(m.group(2)).lower() == want:
            return m.group(1).lower()
    return None


def file_sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1 << 20)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest().lower()


def build_swap_script(pid, target_exe, staged_exe):
    """Mevcut süreç kapandıktan sonra Snipwave.exe'yi güvenle değiştirip yeniden başlatan Windows .bat içeriği."""
    t_exe = os.path.abspath(target_exe)
    s_exe = os.path.abspath(staged_exe)
    bak = t_exe + ".bak"
    return (
        "@echo off\r\n"
        "setlocal\r\n"
        f'set "PID={int(pid)}"\r\n'
        f'set "TARGET={t_exe}"\r\n'
        f'set "NEWEXE={s_exe}"\r\n'
        f'set "BAK={bak}"\r\n'
        "set /a tries=0\r\n"
        ":waitloop\r\n"
        'tasklist /FI "PID eq %PID%" 2>nul | find "%PID%" >nul\r\n'
        "if not errorlevel 1 (\r\n"
        "  set /a tries+=1\r\n"
        "  if %tries% geq 60 goto :swap\r\n"
        "  ping -n 2 127.0.0.1 >nul\r\n"
        "  goto :waitloop\r\n"
        ")\r\n"
        ":swap\r\n"
        "set /a sw=0\r\n"
        ":swaploop\r\n"
        'if exist "%BAK%" del /f /q "%BAK%" >nul 2>&1\r\n'
        'move /y "%TARGET%" "%BAK%" >nul 2>&1\r\n'
        'copy /y "%NEWEXE%" "%TARGET%" >nul 2>&1\r\n'
        "if errorlevel 1 (\r\n"
        '  if exist "%BAK%" move /y "%BAK%" "%TARGET%" >nul 2>&1\r\n'
        "  set /a sw+=1\r\n"
        "  if %sw% lss 15 (\r\n"
        "    ping -n 2 127.0.0.1 >nul\r\n"
        "    goto :swaploop\r\n"
        "  )\r\n"
        "  goto :done\r\n"
        ")\r\n"
        'del /f /q "%BAK%" >nul 2>&1\r\n'
        'del /f /q "%NEWEXE%" >nul 2>&1\r\n'
        'start "" "%TARGET%"\r\n'
        ":done\r\n"
        'del /f /q "%~f0" >nul 2>&1\r\n'
    )


class UpdateManager:
    def __init__(self, repo=None):
        self._lock = threading.Lock()
        self._repo = repo
        self._state = "idle"
        self._info = None
        self._percent = 0.0
        self._downloaded = 0
        self._total = 0
        self._downloaded_path = None
        self._error = None
        self._checked_at = 0.0

    @property
    def repo(self):
        return self._repo or GITHUB_REPO

    def status(self):
        with self._lock:
            info = dict(self._info) if self._info else {}
            latest = info.get("version")
            has_upd = bool(latest and is_newer(latest, APP_VERSION))
            return {
                "state": self._state,
                "repo": self.repo,
                "currentVersion": APP_VERSION,
                "latestVersion": latest,
                "tag": info.get("tag"),
                "name": info.get("name"),
                "notes": info.get("notes") or "",
                "releaseUrl": info.get("releaseUrl") or f"https://github.com/{self.repo}/releases",
                "publishedAt": info.get("publishedAt") or "",
                "assetName": info.get("assetName"),
                "assetSize": info.get("assetSize") or 0,
                "hasUpdate": has_upd,
                "canSelfUpdate": bool(getattr(sys, "frozen", False) and os.name == "nt"),
                "percent": round(self._percent, 1),
                "downloaded": self._downloaded,
                "total": self._total,
                "downloadedPath": self._downloaded_path,
                "error": self._error,
                "checkedAt": self._checked_at,
            }

    def check(self, force=False, fetcher=None):
        with self._lock:
            if self._state in ("downloading", "applying"):
                return self.status()
            if not force and self._checked_at and (time.time() - self._checked_at) < 300:
                return self.status()
            self._state = "checking"
            self._error = None
        try:
            info = (fetcher or fetch_latest_release)(self.repo)
            has_upd = is_newer(info["version"], APP_VERSION)
            with self._lock:
                self._info = info
                self._checked_at = time.time()
                self._error = None
                if has_upd:
                    if self._downloaded_path and os.path.isfile(self._downloaded_path) and info["version"] in os.path.basename(self._downloaded_path):
                        self._state = "ready"
                        self._percent = 100.0
                    else:
                        self._state = "available"
                else:
                    self._state = "up_to_date"
            log("update check:", APP_VERSION, "->", info["version"], "hasUpdate:", has_upd)
        except urllib.error.HTTPError as ex:
            msg = "Henüz yayınlanmış bir sürüm yok." if ex.code == 404 else f"GitHub yanıt hatası (HTTP {ex.code})."
            with self._lock:
                self._state = "up_to_date" if ex.code == 404 else "error"
                self._error = None if ex.code == 404 else msg
                self._checked_at = time.time()
            log("update check http:", ex.code)
        except Exception as ex:
            with self._lock:
                self._state = "error"
                self._error = "Güncelleme kontrol edilemedi: " + str(ex)
                self._checked_at = time.time()
            log("update check error:", ex)
        return self.status()

    def check_silent(self):
        if os.environ.get("SNIPWAVE_NO_UPDATE_CHECK") == "1":
            return
        try:
            self.check(force=False)
        except Exception:
            pass

    def start_download(self, opener=None):
        with self._lock:
            if self._state == "downloading":
                return self.status()
            if self._state == "ready" and self._downloaded_path and os.path.isfile(self._downloaded_path):
                return self.status()
            info = dict(self._info) if self._info else None
            if not info or not is_newer(info.get("version"), APP_VERSION):
                raise ValueError("İndirilecek yeni sürüm bulunamadı.")
            url = info.get("assetUrl")
            if not url:
                raise ValueError("Bu sürümde indirilebilir Snipwave.exe dosyası bulunamadı.")
            if not is_trusted_download_url(url):
                raise ValueError("Güvenilmeyen indirme adresi engellendi.")
            self._state = "downloading"
            self._percent = 0.0
            self._downloaded = 0
            self._total = int(info.get("assetSize") or 0)
            self._error = None

        threading.Thread(target=self._download_worker, args=(info, opener), daemon=True).start()
        return self.status()

    def _download_worker(self, info, opener=None):
        os.makedirs(UPDATES_DIR, exist_ok=True)
        ver = re.sub(r"[^0-9A-Za-z._-]", "_", info["version"])
        dest = os.path.join(UPDATES_DIR, f"Snipwave-{ver}.exe")
        part = dest + ".part"
        open_fn = opener or (lambda u: _http_open(u, timeout=60, headers={"Accept": "application/octet-stream"}))
        try:
            expected_sha = None
            sha_url = info.get("sha256Url")
            if sha_url and is_trusted_download_url(sha_url):
                try:
                    with open_fn(sha_url) as sr:
                        sha_txt = sr.read().decode("utf-8", errors="replace")
                    expected_sha = parse_sha256_sums(sha_txt, info.get("assetName") or "Snipwave.exe")
                except Exception as ex:
                    log("sha256 fetch skipped:", ex)

            with open_fn(info["assetUrl"]) as r:
                final_url = r.geturl() if hasattr(r, "geturl") else info["assetUrl"]
                if final_url and not is_trusted_download_url(final_url):
                    raise ValueError("Yönlendirilen indirme adresi güvenilir değil.")
                cl = int(r.headers.get("Content-Length") or info.get("assetSize") or 0) if hasattr(r, "headers") else int(info.get("assetSize") or 0)
                with self._lock:
                    self._total = cl
                done = 0
                with open(part, "wb") as f:
                    while True:
                        chunk = r.read(1 << 18)
                        if not chunk:
                            break
                        f.write(chunk)
                        done += len(chunk)
                        with self._lock:
                            self._downloaded = done
                            if cl > 0:
                                self._percent = min(99.5, done / cl * 100.0)

            if not os.path.isfile(part) or os.path.getsize(part) < 1024:
                raise ValueError("İndirilen güncelleme dosyası eksik veya bozuk.")
            with open(part, "rb") as f:
                if f.read(2) != b"MZ":
                    raise ValueError("İndirilen dosya geçerli bir Windows çalıştırılabilir dosyası değil.")
            if expected_sha:
                actual = file_sha256(part)
                if actual != expected_sha:
                    raise ValueError("SHA-256 doğrulaması başarısız; indirme iptal edildi.")

            os.replace(part, dest)
            with self._lock:
                self._downloaded_path = dest
                self._percent = 100.0
                self._state = "ready"
                self._error = None
            log("update downloaded:", dest)
        except Exception as ex:
            if os.path.exists(part):
                try:
                    os.remove(part)
                except OSError:
                    pass
            with self._lock:
                self._state = "error"
                self._error = str(ex)
            log("update download error:", ex)

    def apply_update(self):
        with self._lock:
            staged = self._downloaded_path
            if self._state != "ready" or not staged or not os.path.isfile(staged):
                raise ValueError("Uygulanmaya hazır indirilmiş bir güncelleme yok.")
            self._state = "applying"

        with open(staged, "rb") as f:
            if f.read(2) != b"MZ":
                raise ValueError("Geçersiz güncelleme dosyası.")

        if getattr(sys, "frozen", False) and os.name == "nt":
            target_exe = os.path.abspath(sys.executable)
            bat = os.path.join(tempfile.gettempdir(), f"snipwave_update_{os.getpid()}.bat")
            with open(bat, "w", encoding="utf-8") as f:
                f.write(build_swap_script(os.getpid(), target_exe, staged))
            flags = NOWIN | subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
            subprocess.Popen(["cmd.exe", "/c", bat], creationflags=flags, close_fds=True)
            log("update applying:", staged, "->", target_exe)
            fn = DESKTOP.get("force_close")
            if fn:
                fn()
            return {"ok": True, "restarting": True, "target": target_exe}

        # Geliştirme / kaynak kod modunda python.exe üzerine yazma; dist/Snipwave.exe olarak kaydet
        dist_dir = os.path.join(APP_DIR, "dist")
        os.makedirs(dist_dir, exist_ok=True)
        saved = os.path.join(dist_dir, "Snipwave.exe")
        shutil.copy2(staged, saved)
        with self._lock:
            self._state = "ready"
        log("update saved (dev mode):", saved)
        return {"ok": True, "restarting": False, "savedTo": saved}


UPDATER = UpdateManager()
