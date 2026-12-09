<div align="center">
  <img src="assets/logo.png" alt="Snipwave" width="88" />
  <h1>Snipwave</h1>
  <p>Fast local Windows video &amp; audio editor (Python + FFmpeg + WebView2).</p>
  <p>
    <a href="https://github.com/Nitoeus/Snipwave/releases/latest"><strong>Download Snipwave.exe</strong></a>
    ·
    <a href="LICENSE">MIT License</a>
  </p>
</div>

- **Timeline:** Multi-track video &amp; audio (split, trim, merge, speed, zoom/pan, `xfade` transitions).
- **Overlays &amp; Live FX:** Color/sharpen preview, text, PNG watermarks, `.srt`/`.ass`/`.vtt` subtitles.
- **Audio:** Noise Gate, denoise, compressor, auto-ducking, `-14 LUFS` normalize, silence cut.
- **Export:** H.264/HEVC (CPU, NVENC, QSV, AMF), Instant Cut (`-c copy`), GIF/WebP, MP3/M4A/WAV, batch queue.
- **Auto-Update:** Checks GitHub Releases on startup and updates `Snipwave.exe` in one click.

```powershell
python -m pip install -r requirements.txt
python snipwave.py
```
