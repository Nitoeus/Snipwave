"""Snipwave v2 sunucu cephesi — modüler backend paketini dışa aktarır."""
from backend.config import *  # noqa: F401,F403
from backend.media import *  # noqa: F401,F403
from backend.ffmpeg_ops import *  # noqa: F401,F403
from backend.win_shell import *  # noqa: F401,F403
from backend.updater import *  # noqa: F401,F403
from backend.server import *  # noqa: F401,F403

if __name__ == "__main__":
    main()
