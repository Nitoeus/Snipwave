<div align="center">
  <img src="assets/logo.png" alt="Snipwave" width="88" />
  <h1>Snipwave</h1>
  <p>Fast local Windows video &amp; audio editor (Python + FFmpeg + WebView2).</p>
  <p>
    <a href="https://github.com/Nitoeus/Snipwave/releases/latest"><strong>Download Latest</strong></a> ·
    <a href="LICENSE">GPL-3.0 License</a>
  </p>
</div>

## Features

- **Timeline:** Multi-track video &amp; audio editing (split, trim, merge, speed, zoom/pan, `xfade` transitions).
- **Overlays &amp; Live FX:** Real-time color/sharpen preview, text overlays, PNG watermarks, `.srt`/`.ass`/`.vtt` subtitles.
- **Audio Processing:** Noise gate, denoise, compressor, auto-ducking, `-14 LUFS` loudness normalization, silence cut.
- **Export:** H.264/HEVC (CPU, NVENC, QSV, AMF), Instant Cut (`-c copy`), GIF/WebP, MP3/M4A/WAV, batch queue.
- **Auto-Update:** Checks GitHub Releases on startup for one-click updates.

## Run from Source

```powershell
python -m pip install -r requirements.txt
python snipwave.py
```

## Build Release

```powershell
.\build.bat
```

## License

Licensed under [GNU GPL v3.0](LICENSE) — © 2026 Nitoeus.
