"""Snipwave v2 yapılandırma, yollar ve ortak yardımcılar."""
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time

APP_NAME = "Snipwave"
APP_VERSION = "1.0.0"
GITHUB_REPO = os.environ.get("SNIPWAVE_REPO", "Nitoeus/Snipwave")
CACHE_LIMIT = 3 * 1024 ** 3  # önbellek bu boyutu aşarsa en eski dosyalar silinir

APP_DIR = getattr(sys, "_MEIPASS", os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA_DIR = os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), APP_NAME)
os.makedirs(DATA_DIR, exist_ok=True)
CACHE = os.path.join(tempfile.gettempdir(), "snipwave_cache")
UPLOADS = os.path.join(CACHE, "uploads")
os.makedirs(UPLOADS, exist_ok=True)
NOWIN = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
TOKEN = secrets.token_hex(16)
PREFERRED_PORT = 47831
LOG_PATH = os.path.join(DATA_DIR, "snipwave.log")
INSTANCE_FILE = os.path.join(DATA_DIR, "instance.json")

DESKTOP = {"on": False, "dialog": None, "lang": None, "on_open_paths": None, "force_close": None}
PENDING_PATHS = []
PENDING_LOCK = threading.Lock()


def system_lang():
    """Windows arayüz dili Türkçe ise 'tr', değilse 'en'."""
    try:
        if os.name == "nt":
            import ctypes
            return "tr" if (ctypes.windll.kernel32.GetUserDefaultUILanguage() & 0x3FF) == 0x1F else "en"
    except Exception:
        pass
    import locale
    return "tr" if (locale.getlocale()[0] or "").lower().startswith(("tr", "turkish")) else "en"


SYS_LANG = system_lang()
VIDEO_EXT = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v", ".ts", ".mts", ".m2ts", ".flv", ".wmv", ".3gp"}
AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac", ".opus", ".wma"}
MEDIA_EXT = VIDEO_EXT | AUDIO_EXT
IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}
SUB_EXT = {".srt", ".ass", ".vtt"}
PROJECT_EXT = ".snipwave"


LOG_MAX_BYTES = 2 * 1024 * 1024  # 2 MB üstünde log döndürülür
_LOG_LOCK = threading.Lock()


def log(*a):
    try:
        line = time.strftime("%Y-%m-%d %H:%M:%S ") + " ".join(str(x) for x in a) + "\n"
        with _LOG_LOCK:
            try:
                if os.path.isfile(LOG_PATH) and os.path.getsize(LOG_PATH) >= LOG_MAX_BYTES:
                    backup = LOG_PATH + ".1"
                    os.replace(LOG_PATH, backup)
            except OSError:
                pass
            with open(LOG_PATH, "a", encoding="utf-8") as f:
                f.write(line)
    except Exception:
        pass


def find_ffmpeg():
    bundled = os.path.join(APP_DIR, "ffmpeg", "ffmpeg.exe")
    if os.path.isfile(bundled):
        return bundled
    p = shutil.which("ffmpeg")
    if p:
        return p
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


FFMPEG = find_ffmpeg()


def run(args, timeout=None):
    return subprocess.run(args, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", creationflags=NOWIN, timeout=timeout)
