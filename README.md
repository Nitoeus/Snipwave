<div align="center">
  <img src="assets/logo.png" alt="Snipwave" width="96" />
  <h1>Snipwave</h1>
  <p><strong>Fast, local Windows video &amp; audio editor powered by Python, FFmpeg, and WebView2.</strong></p>

  <p>
    <a href="https://github.com/Nitoeus/Snipwave/releases/latest">
      <img src="https://img.shields.io/github/v/release/Nitoeus/Snipwave?style=flat-square&color=7c6cff" alt="Latest Release" />
    </a>
    <a href="https://github.com/Nitoeus/Snipwave/releases">
      <img src="https://img.shields.io/github/downloads/Nitoeus/Snipwave/total?style=flat-square" alt="Downloads" />
    </a>
    <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6?style=flat-square" alt="Windows" />
    <a href="LICENSE">
      <img src="https://img.shields.io/github/license/Nitoeus/Snipwave?style=flat-square" alt="License" />
    </a>
  </p>

  <p>
    <a href="https://github.com/Nitoeus/Snipwave/releases/latest"><strong>Download Snipwave.exe</strong></a>
    ·
    <a href="#features">Features</a>
    ·
    <a href="#development">Development</a>
  </p>
</div>

---

## Download

1. Download `Snipwave.exe` from [**GitHub Releases**](https://github.com/Nitoeus/Snipwave/releases/latest).
2. Run it directly — FFmpeg is bundled inside, no installation required.
3. Built-in auto-updater checks GitHub Releases on startup and updates in one click (verified with `SHA256SUMS.txt`).

## Features

- **Multi-track timeline** — Video, linked audio, and multi-track audio (e.g. game + mic) with split, trim, merge, speed, zoom/pan, and `xfade` transitions.
- **Live preview** — Hardware-accelerated SVG color & sharpen filters, text overlays, PNG/WebP watermarks, `.srt`/`.ass`/`.vtt` subtitles, and stereo VU/dB meter.
- **Audio tools** — Noise Gate, FFmpeg denoise, compressor, auto-ducking, `-14 LUFS` loudness normalization, and automatic silence detection/cutting.
- **Fast export** — H.264 / H.265 (CPU, NVIDIA NVENC, Intel QSV, AMD AMF), lossless Instant Cut (`-c copy`), optimized GIF / WebP, audio-only (MP3 / M4A / WAV), and marker-based batch queue.
- **Desktop integration** — `.snipwave` project files with missing-media relinking, Windows Explorer context menu, and Turkish / English UI.

## Development

**Requirements:** Windows 10/11, Python 3.11+, Microsoft Edge WebView2 Runtime.
