"""Snipwave v2 otomatik entegrasyon ve birim testleri."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
os.environ.setdefault("SNIPWAVE_NO_UPDATE_CHECK", "1")

import app  # noqa: E402


def http_req(url, method="GET", data=None, headers=None):
    hdrs = dict(headers or {})
    body = None
    if data is not None:
        body = json.dumps(data).encode("utf-8")
        hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=body, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


class TestSnipwaveV2(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="snipwave_v2_test_")
        ff = app.FFMPEG
        assert ff, "FFmpeg bulunamadi"

        # 1) 3 saniyelik video + sessizlik iceren ses (0.8s..2.2s sessiz)
        cls.vid1 = os.path.join(cls.tmp, "vid1.mp4")
        subprocess.run([
            ff, "-y", "-v", "error",
            "-f", "lavfi", "-i", "testsrc=duration=3:size=320x240:rate=30",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=0.8",
            "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo:d=1.4",
            "-f", "lavfi", "-i", "sine=frequency=660:duration=0.8",
            "-filter_complex", "[1:a][2:a][3:a]concat=n=3:v=0:a=1[a]",
            "-map", "0:v", "-map", "[a]",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", cls.vid1,
        ], check=True)

        # 2) Ikinci video + cift ses izi (oyun + mikrofon)
        cls.vid2 = os.path.join(cls.tmp, "vid2.mp4")
        subprocess.run([
            ff, "-y", "-v", "error",
            "-f", "lavfi", "-i", "color=c=blue:s=320x240:d=2:r=30",
            "-f", "lavfi", "-i", "sine=frequency=330:duration=2",
            "-f", "lavfi", "-i", "sine=frequency=880:duration=2",
            "-map", "0:v", "-map", "1:a", "-map", "2:a",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", cls.vid2,
        ], check=True)

        # 3) Test PNG filigrani
        cls.logo = os.path.join(cls.tmp, "logo.png")
        subprocess.run([
            ff, "-y", "-v", "error",
            "-f", "lavfi", "-i", "color=c=red:s=64x64:d=0.1",
            "-frames:v", "1", cls.logo,
        ], check=True)

        # 4) Test SRT altyazi
        cls.srt = os.path.join(cls.tmp, "test.srt")
        with open(cls.srt, "w", encoding="utf-8") as f:
            f.write("1\n00:00:00,100 --> 00:00:02,000\nMerhaba Snipwave v2!\n")

        cls.m1 = app.register_media(cls.vid1)
        cls.m2 = app.register_media(cls.vid2)

        # Canli yerel sunucu (ephemeral port)
        app.PREFERRED_PORT = 0
        # server modulu icindeki PREFERRED_PORT'u da sifirla
        import backend.server as srv_mod
        srv_mod.PREFERRED_PORT = 0
        cls.server, cls.url = app.start_server()
        cls.srv_thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.srv_thread.start()

    @classmethod
    def tearDownClass(cls):
        try:
            cls.server.shutdown()
            cls.server.server_close()
        except Exception:
            pass
        app.remove_instance_file()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_01_probe_and_silence(self):
        self.assertEqual(self.m1["width"], 320)
        self.assertEqual(self.m1["height"], 240)
        self.assertEqual(self.m2["audioTracks"], 2)
        segs = app.detect_silence(self.vid1, noise_db=-35, min_dur=0.5, duration=self.m1["duration"])
        self.assertTrue(len(segs) >= 1, f"Sessizlik bulunamadi: {segs}")
        self.assertTrue(any(s["duration"] >= 0.8 for s in segs), segs)

    def test_02_snapshot(self):
        snap_out = os.path.join(self.tmp, "snap.png")
        res = app.extract_snapshot(self.vid1, 0.5, snap_out, fx={"brightness": 0.1, "rotate": 90, "flipH": True})
        self.assertTrue(os.path.isfile(snap_out))
        self.assertGreater(res["size"], 100)
        with open(snap_out, "rb") as f:
            self.assertEqual(f.read(8), b"\x89PNG\r\n\x1a\n")

    def test_03_check_copy_rejects_v2_fx(self):
        c_fx = app.Clip({"id": self.m1["id"], "in": 0, "out": 2, "fx": {"brightness": 0.2}})
        with self.assertRaises(ValueError):
            app.check_copy([c_fx], 320, 240)

        c_tr = app.Clip({"id": self.m1["id"], "in": 0, "out": 2, "trans": {"type": "fade", "dur": 0.5}})
        with self.assertRaises(ValueError):
            app.check_copy([c_tr], 320, 240)

        c_plain = app.Clip({"id": self.m1["id"], "in": 0, "out": 2})
        with self.assertRaises(ValueError):
            app.check_copy([c_plain], 320, 240, {"overlays": [{"kind": "text", "text": "x"}]})

    def test_04_full_v2_encode_fx_xfade_overlays_subs_ducking(self):
        out = os.path.join(self.tmp, "full_v2.mp4")
        clips = [
            app.Clip({
                "id": self.m1["id"], "in": 0, "out": 2.0,
                "fx": {"brightness": 0.08, "contrast": 1.1, "saturation": 1.2, "sharpen": 0.5, "rotate": 90, "flipH": True},
                "denoise": True, "compress": True,
            }),
            app.Clip({
                "id": self.m2["id"], "in": 0, "out": 2.0,
                "trans": {"type": "fade", "dur": 0.5},
            }),
        ]
        aclips = [
            app.AClip({
                "id": self.m2["id"], "in": 0, "out": 1.8, "start": 0.2,
                "track": 1, "denoise": True, "compress": True, "duck": True,
            })
        ]
        opts = {
            "codec": "h264", "encoder": "cpu", "speed": "fast", "quality": "mid",
            "audio": True, "abr": 128, "bg": "black", "normalize": False,
            "overlays": [
                {"kind": "text", "text": "Türkçe ŞĞÜİÖÇ test!", "size": 24, "color": "#ffffff", "x": 0.5, "y": 0.2, "bg": True, "start": 0.1, "end": 2.5},
                {"kind": "image", "path": self.logo, "scale": 0.2, "opacity": 0.8, "x": 0.9, "y": 0.1},
            ],
            "subtitle": {"path": self.srt},
        }
        job = app.Job("export")
        app.export_worker(job, clips, 320, 240, 30.0, opts, out, aclips)
        self.assertEqual(job.state, "done", f"Export error: {job.error}")
        self.assertTrue(os.path.isfile(out))
        info = app.probe(out)
        self.assertEqual(info["width"], 320)
        self.assertEqual(info["height"], 240)
        self.assertGreater(info["duration"], 3.0)

    def test_05_gif_and_webp_export(self):
        c = app.Clip({"id": self.m1["id"], "in": 0, "out": 1.2})
        out_gif = os.path.join(self.tmp, "out.gif")
        job_g = app.Job("export")
        app.export_worker(job_g, [c], 160, 120, 30.0, {"container": "gif", "fps": 12}, out_gif, ())
        self.assertEqual(job_g.state, "done", job_g.error)
        with open(out_gif, "rb") as f:
            self.assertEqual(f.read(6), b"GIF89a")

        out_webp = os.path.join(self.tmp, "out.webp")
        job_w = app.Job("export")
        app.export_worker(job_w, [c], 160, 120, 30.0, {"container": "webp", "fps": 12, "quality": "mid"}, out_webp, ())
        self.assertEqual(job_w.state, "done", job_w.error)
        with open(out_webp, "rb") as f:
            hdr = f.read(12)
            self.assertTrue(hdr.startswith(b"RIFF") and hdr[8:12] == b"WEBP", hdr)

    def test_06_http_server_static_auth_projects_queue(self):
        # 1. Static files & caps
        st, body = http_req(self.url + "api/caps")
        self.assertEqual(st, 200)
        caps = json.loads(body)
        self.assertEqual(caps["version"], "1.0.0")

        for path in ("", "static/style.css", "static/main.js", "static/modules/core.js", "static/modules/editor.js", "static/modules/overlays.js"):
            st, b = http_req(self.url + path)
            self.assertEqual(st, 200, path)
            self.assertGreater(len(b), 20)

        # Path traversal engellenmeli
        st, _ = http_req(self.url + "static/../app.py")
        self.assertEqual(st, 404)

        # 2. Auth & validation
        st, _ = http_req(self.url + "api/ping", method="POST", data={})
        self.assertEqual(st, 403)
        st, _ = http_req(self.url + f"api/thumb?id={self.m1['id']}&i=-1&n=1")
        self.assertEqual(st, 400)

        hdr = {"X-Token": app.TOKEN}

        # 3. Project save & load round-trip
        proj_path = os.path.join(self.tmp, "demo.snipwave")
        proj_data = {"version": 2, "aspect": "16:9", "clips": [{"path": self.vid1, "in": 0, "out": 1.5}], "markers": [{"id": "m1", "t": 0.5}]}
        st, b = http_req(self.url + "api/project/save", "POST", {"path": proj_path, "project": proj_data}, hdr)
        self.assertEqual(st, 200, b)
        st, b = http_req(self.url + "api/project/load", "POST", {"path": proj_path}, hdr)
        self.assertEqual(st, 200, b)
        loaded = json.loads(b)
        self.assertEqual(loaded["project"]["aspect"], "16:9")
        self.assertEqual(loaded["project"]["markers"][0]["t"], 0.5)

        # 4. External open & pending_files round-trip (GET 405, yetkisiz POST 403, yetkili POST 200)
        st, _ = http_req(self.url + "api/open_external", "POST", {"paths": [self.vid1]}, hdr)
        self.assertEqual(st, 200)
        st, _ = http_req(self.url + "api/pending_files")
        self.assertEqual(st, 405)
        st, _ = http_req(self.url + "api/pending_files", "POST", {})
        self.assertEqual(st, 403)
        st, b = http_req(self.url + "api/pending_files", "POST", {}, hdr)
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(b)["paths"], [os.path.abspath(self.vid1)])
        st, b = http_req(self.url + "api/pending_files", "POST", {}, hdr)
        self.assertEqual(json.loads(b)["paths"], [])

        # 5. Export Queue execution
        q_out = os.path.join(self.tmp, "queued.mp4")
        q_item = {
            "clips": [{"id": self.m1["id"], "in": 0, "out": 1.0}],
            "aclips": [], "W": 320, "H": 240, "fps": 30,
            "out": q_out, "name": "queued.mp4", "presetName": "Test",
            "opts": {"codec": "h264", "encoder": "cpu", "speed": "fast", "quality": "mid", "audio": True, "abr": 96},
        }
        st, b = http_req(self.url + "api/queue/add", "POST", {"items": [q_item]}, hdr)
        self.assertEqual(st, 200, b)
        deadline = time.time() + 30
        final_state = None
        while time.time() < deadline:
            _, qb = http_req(self.url + "api/queue")
            items = json.loads(qb)["items"]
            if items and items[-1]["state"] in ("done", "error", "cancelled"):
                final_state = items[-1]["state"]
                break
            time.sleep(0.25)
        self.assertEqual(final_state, "done")
        self.assertTrue(os.path.isfile(q_out))

    def test_07_win_shell_integration(self):
        import secrets
        import winreg
        from backend.win_shell import _delete_tree

        test_base = f"Software\\SnipwaveTestClasses_{secrets.token_hex(6)}"
        try:
            st0 = app.shell_integration_status(base_key=test_base)
            self.assertTrue(st0["supported"])
            self.assertFalse(st0["installed"])

            st1 = app.install_shell_integration(lang="tr", base_key=test_base, notify=False)
            self.assertTrue(st1["installed"])
            self.assertTrue(st1["contextMenu"])
            self.assertTrue(st1["projectAssoc"])
            self.assertIn('"%1"', st1["command"])

            st2 = app.uninstall_shell_integration(base_key=test_base, notify=False)
            self.assertFalse(st2["installed"])
            self.assertFalse(st2["contextMenu"])
            self.assertFalse(st2["projectAssoc"])
        finally:
            _delete_tree(winreg, winreg.HKEY_CURRENT_USER, test_base)

        # HTTP endpoint status, auth & validation
        code, body = http_req(self.url + "api/shell_integration")
        self.assertEqual(code, 200)
        self.assertTrue(json.loads(body)["supported"])

        code, _ = http_req(self.url + "api/shell_integration", "POST", {"action": "install"})
        self.assertEqual(code, 403)
        code, _ = http_req(self.url + "api/shell_integration", "POST", {"action": "invalid"}, {"X-Token": app.TOKEN})
        self.assertEqual(code, 400)

    def test_08_deferred_delete_on_active_export(self):
        import backend.ffmpeg_ops as fops

        del_vid = os.path.join(self.tmp, "del_me.mp4")
        shutil.copy2(self.vid1, del_vid)
        dm = app.register_media(del_vid)
        hdr = {"X-Token": app.TOKEN}

        # 1) Aktif export varken silme ertelenmeli
        job = app.Job("export")
        job.source_paths = {os.path.normcase(os.path.abspath(del_vid))}
        try:
            code, body = http_req(self.url + "api/trash", "POST", {"path": del_vid}, hdr)
            self.assertEqual(code, 200, body)
            res = json.loads(body)
            self.assertTrue(res["deferred"])
            self.assertTrue(os.path.isfile(del_vid))

            code, pb = http_req(self.url + "api/pending_deletes")
            self.assertEqual(code, 200)
            pd = json.loads(pb)
            self.assertEqual(len(pd["items"]), 1)
            self.assertEqual(pd["items"][0]["state"], "waiting")

            # Rename engellenmeli
            code, _ = http_req(self.url + "api/rename", "POST", {"path": del_vid, "name": "newname.mp4"}, hdr)
            self.assertEqual(code, 400)

            # Vazgeç testi
            code, _ = http_req(self.url + "api/pending_deletes/cancel", "POST", {"path": del_vid}, hdr)
            self.assertEqual(code, 200)
            _, pb2 = http_req(self.url + "api/pending_deletes")
            self.assertEqual(json.loads(pb2)["items"], [])
        finally:
            job.state = "done"

        # 2) Gerçek export sırasında erteleme + export bitince otomatik silinme
        orig_recycle = fops.send_to_recycle_bin
        fops.send_to_recycle_bin = lambda p: os.remove(p)
        try:
            out_exp = os.path.join(self.tmp, "exp_del_test.mp4")
            clip = app.Clip({"id": dm["id"], "in": 0, "out": 2.5})
            real_job = app.Job("export")
            real_job.out = out_exp
            real_job.source_paths = fops.collect_source_paths([clip], [], {})
            t = threading.Thread(
                target=app.export_worker,
                args=(real_job, [clip], 320, 240, 30.0, {"codec": "h264", "encoder": "cpu", "speed": "fast", "quality": "mid"}, out_exp, ()),
                daemon=True,
            )
            t.start()

            code, body = http_req(self.url + "api/trash", "POST", {"path": del_vid}, hdr)
            self.assertEqual(code, 200, body)
            self.assertTrue(json.loads(body)["deferred"])
            self.assertTrue(os.path.isfile(del_vid))

            t.join(timeout=30)
            self.assertEqual(real_job.state, "done", real_job.error)
            self.assertTrue(os.path.isfile(out_exp))
            self.assertFalse(os.path.exists(del_vid), "Export bittikten sonra dosya silinmeliydi")

            _, pb3 = http_req(self.url + "api/pending_deletes")
            items3 = json.loads(pb3)["items"]
            self.assertTrue(items3 and items3[0]["state"] == "done", items3)
            http_req(self.url + "api/pending_deletes/clear", "POST", {}, hdr)
        finally:
            fops.send_to_recycle_bin = orig_recycle

    def test_09_v4_ui_and_timeline_features(self):
        for path, needles, absent in [
            ("", ["<title>Snipwave</title>", 'id="pVol"', 'id="tlMarquee"', 'id="tlHeadRes"', 'id="tMerge"', 'id="btnOverlays"', 'id="btnQueue"', 'id="swVideoFx"', 'type="module"'], ['id="prevQual"', 'v2badge', 'Snipwave v9', 'Snipwave v10']),
            ("static/modules/editor.js", ["applyPreviewVolume", "monitorGain", "Mikrofon sesi", "openTlCtx", "selectAllTL", "lhres", "accSection", "bindAccordions", "peekExpDock"], ["previewQual"]),
            ("static/modules/presets.js", ["b-orig", "b-discord", "b-yt", "b-shorts", "b-gif", "b-mp3"], ["id:'b-nitro'", "id:'b-120'", "id:'b-small'", "id:'b-webp'"]),
            ("static/style.css", [".lanelbl.mic", ".aclip.mic", "#tlMarquee", ".lhres", ".iacc", ".iacchd", ".iaccbd", "top:64px", ".relink-item"], []),
            ("static/modules/queue.js", ["showSnapshotCard"], []),
            ("static/modules/overlays.js", ["lookgrid", "swVideoFx"], []),
        ]:
            code, raw = http_req(self.url + path)
            self.assertEqual(code, 200)
            txt = raw.decode("utf-8")
            for needle in needles:
                self.assertIn(needle, txt)
            for forbidden in absent:
                self.assertNotIn(forbidden, txt)

    def test_10_v5_wave_markers_lib_multi_and_fixes(self):
        import struct
        wave_file = app.make_wave(self.m1, 0)
        self.assertTrue(wave_file and os.path.isfile(wave_file))
        self.assertIn("_wave2", os.path.basename(wave_file))
        with open(wave_file, "rb") as f:
            hdr = f.read(24)
        self.assertEqual(hdr[:8], b"\x89PNG\r\n\x1a\n")
        w, h = struct.unpack(">II", hdr[16:24])
        self.assertEqual((w, h), (4000, 180))

        for path, needles, absent in [
            ("", ["<title>Snipwave</title>", 'id="libSelBar"', 'id="tMerge"', 'id="bVu"'], ['v2badge']),
            ("static/modules/editor.js", ["trashFiles", "selectAllLib", "pdelSeq", "volline", "waveAmpScale", "volToPctY", "mergeClips", "canMergeTwoVideos", "trashingPaths", "origLinked", "applyVuVis", "syncDockBar"], []),
            ("static/modules/settings.js", ["applyTheme", "themegrid", "aset-side", "aset-head"], ["obsidian", "sakura", "sunset", "dracula"]),
            ("static/modules/queue.js", ["#facc15", "getExpDockList"], []),
            ("static/modules/i18n.js", ["Klipler birleştirildi", "window.trNode = trNode"], []),
            ("static/style.css", ["background:transparent;border:0", ".volline", ".stage.novum #vuMeter", "#expDockBar", ".aset-side", ".aset-head", ".theme-prev", '[data-theme="mono"]', '[data-theme="graphite"]', '[data-theme="stone"]', '[data-theme="sage"]', '[data-theme="carbon"]'], ['[data-theme="obsidian"]', '[data-theme="sakura"]', '[data-theme="sunset"]', '[data-theme="dracula"]']),
        ]:
            code, raw = http_req(self.url + path)
            self.assertEqual(code, 200)
            txt = raw.decode("utf-8")
            for needle in needles:
                self.assertIn(needle, txt)
            for forbidden in absent:
                self.assertNotIn(forbidden, txt)
        _, css_raw = http_req(self.url + "static/style.css")
        self.assertNotIn("#tMarker svg", css_raw.decode("utf-8"))

    def test_11_v7_zoom_pan_ffmpeg_filter_fix(self):
        """Statik ve animasyonlu zoom/pan (black & blur) FFmpeg 'No such filter' hatası vermeden dışa aktarılmalı."""
        cases = [
            ("zoom_static_black.mp4", {"id": self.m1["id"], "in": 0, "out": 1.0, "k0": {"z": 1.5, "cx": 0.7, "cy": 0.3}}, "black"),
            ("zoom_static_blur.mp4", {"id": self.m1["id"], "in": 0, "out": 1.0, "k0": {"z": 1.4, "cx": 0.3, "cy": 0.7}}, "blur"),
            ("zoom_anim_black.mp4", {"id": self.m1["id"], "in": 0, "out": 1.0, "k0": {"z": 1.0, "cx": 0.5, "cy": 0.5}, "k1": {"z": 1.6, "cx": 0.7, "cy": 0.3}, "ease": True}, "black"),
            ("zoom_anim_blur.mp4", {"id": self.m1["id"], "in": 0, "out": 1.0, "k0": {"z": 1.0, "cx": 0.5, "cy": 0.5}, "k1": {"z": 1.5, "cx": 0.3, "cy": 0.6}, "ease": True}, "blur"),
        ]
        for fname, clip_d, bg in cases:
            out_p = os.path.join(self.tmp, fname)
            job = app.Job("export")
            c = app.Clip(clip_d)
            app.export_worker(
                job, [c], 320, 240, 30.0,
                {"codec": "h264", "encoder": "cpu", "speed": "fast", "quality": "mid", "audio": True, "abr": 96, "bg": bg},
                out_p, (),
            )
            self.assertEqual(job.state, "done", f"{fname}: {job.error}")
            self.assertTrue(os.path.isfile(out_p) and os.path.getsize(out_p) > 500, fname)

    def test_12_v7_noisegate_and_dock_thumbs(self):
        """Noise Gate FFmpeg dışa aktarmada sorunsuz çalışmalı; ters oynatma ve bip kaldırılmış olmalı."""
        c = app.Clip({
            "id": self.m1["id"], "in": 0, "out": 1.6,
            "gate": True, "gateDb": -38,
        })
        a = app.AClip({
            "id": self.m2["id"], "in": 0, "out": 1.5, "start": 0.1, "track": 1,
            "gate": True, "gateDb": -35,
        })
        out_p = os.path.join(self.tmp, "noisegate.mp4")
        job = app.Job("export")
        app.export_worker(
            job, [c], 320, 240, 30.0,
            {"codec": "h264", "encoder": "cpu", "speed": "fast", "quality": "mid", "audio": True, "abr": 96},
            out_p, [a],
        )
        self.assertEqual(job.state, "done", job.error)
        self.assertTrue(os.path.isfile(out_p) and os.path.getsize(out_p) > 500)

        for path, needles, absent in [
            ("", [], ['id="tRev"', 'id="tCensor"']),
            ("static/modules/editor.js", ["liveGateGain", "expthumb"], ["toggleReverse", "c.reverse", "rev_preview", "addCensorAtPlayhead", "setPreviewBeep", "drawCensors"]),
            ("static/modules/overlays.js", ["fxGate", "fxGateDb", "⇄ Yatay çevir", "Koyu arka plan"], ["cAddBeep", "cAddMute"]),
            ("static/style.css", [".expthumb"], [".revfx", ".censorrow", ".censorpill"]),
        ]:
            code, raw = http_req(self.url + path)
            self.assertEqual(code, 200)
            txt = raw.decode("utf-8")
            for needle in needles:
                self.assertIn(needle, txt)
            for forbidden in absent:
                self.assertNotIn(forbidden, txt)

    def test_13_v10_final_speed_and_branding(self):
        """Final sürüm: tek geçişte şerit kare, öncelikli probe, hızlı ses izi ve temiz Snipwave markalaması."""
        import struct

        # 1) /api/strip geçerli JPEG sprite şeridi ve beklenen boyutları üretmeli (8 * 160 x 90)
        code, raw = http_req(self.url + f"api/strip?id={self.m1['id']}&n=8")
        self.assertEqual(code, 200)
        self.assertTrue(raw.startswith(b"\xff\xd8") and len(raw) > 1000)

        def jpeg_size(data):
            i = 2
            while i < len(data) - 9:
                if data[i] != 0xFF:
                    i += 1
                    continue
                marker = data[i + 1]
                if marker in (0xC0, 0xC1, 0xC2):
                    h, w = struct.unpack(">HH", data[i + 5:i + 9])
                    return w, h
                seg_len = struct.unpack(">H", data[i + 2:i + 4])[0]
                i += 2 + seg_len
            return None

        self.assertEqual(jpeg_size(raw), (8 * 160, 90))

        # 2) Priority probe çalışmalı
        hdr = {"X-Token": app.TOKEN}
        st, pbody = http_req(self.url + "api/probe", "POST", {"path": self.vid1, "priority": True}, hdr)
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(pbody)["id"], self.m1["id"])

        # 3) Ek ses izi çıkarma (kopya + fallback) çalışmalı
        trk_path = app.make_track_audio(self.m2, 1)
        self.assertTrue(trk_path and os.path.isfile(trk_path) and os.path.getsize(trk_path) > 500)

        # 4) Arayüz ve sunucu iyileştirmeleri mevcut olmalı, sürüm rozeti olmamalı
        code, idx = http_req(self.url + "")
        self.assertEqual(code, 200)
        html = idx.decode("utf-8")
        self.assertIn("<title>Snipwave</title>", html)
        self.assertNotIn("v2badge", html)
        self.assertGreaterEqual(app.Server.request_queue_size, 64)

        _, js_raw = http_req(self.url + "static/modules/editor.js")
        js = js_raw.decode("utf-8")
        self.assertIn("pauseLibProbes", js)
        self.assertIn("/api/strip", js)
        self.assertIn("showCloseExportModal", js)

        _, css_raw = http_req(self.url + "static/style.css")
        self.assertIn(".cw-wrap", css_raw.decode("utf-8"))

        # 5) /api/force_close token doğrulaması
        st_unauth, _ = http_req(self.url + "api/force_close", "POST", {})
        self.assertEqual(st_unauth, 403)
        st_ok, _ = http_req(self.url + "api/force_close", "POST", {}, hdr)
        self.assertEqual(st_ok, 200)

        # 6) Windows Ses Düzey Karıştırıcısı oturum adlandırma modülü hatasız çalışmalı
        from backend.win_audio import brand_audio_sessions, descendant_pids
        pids = descendant_pids(os.getpid())
        self.assertIn(os.getpid(), pids)
        self.assertIsInstance(brand_audio_sessions(os.getpid()), int)
        self.assertIn("warmupAudioSession", js)

    def test_14_hardening_log_rotation_locks_ass_and_relink(self):
        """Log rotasyonu, atomik export kilidi, .ass altyazı koruması, lock temizliği ve win_shell hedefi."""
        import backend.config as cfg
        import backend.ffmpeg_ops as fops
        import backend.media as med
        import backend.win_shell as ws

        # 1) win_shell.py Snipwave_v3.exe aramamalı, dist/Snipwave.exe desteklemeli
        target, cmd, _ = ws.resolve_launch_target()
        self.assertNotIn("Snipwave_v3.exe", target)
        self.assertNotIn("Snipwave_v3.exe", cmd)

        # 2) Log rotasyonu
        orig_log, orig_max = cfg.LOG_PATH, cfg.LOG_MAX_BYTES
        try:
            cfg.LOG_PATH = os.path.join(self.tmp, "rot.log")
            cfg.LOG_MAX_BYTES = 64
            cfg.log("A" * 80)
            cfg.log("B" * 10)
            self.assertTrue(os.path.isfile(cfg.LOG_PATH + ".1"))
            self.assertLess(os.path.getsize(cfg.LOG_PATH), 64)
        finally:
            cfg.LOG_PATH, cfg.LOG_MAX_BYTES = orig_log, orig_max

        # 3) Atomik start_export_job ikinci eşzamanlı export'u reddetmeli
        j1 = fops.start_export_job(os.path.join(self.tmp, "a.mp4"), [])
        try:
            with self.assertRaises(ValueError):
                fops.start_export_job(os.path.join(self.tmp, "b.mp4"), [])
        finally:
            j1.state = "done"

        # 4) .ass altyazı force_style ile ezilmemeli; .srt özel fontSize alabilmeli
        ass_path = os.path.join(self.tmp, "styled.ass")
        with open(ass_path, "w", encoding="utf-8") as f:
            f.write("[Script Info]\nScriptType: v4.00+\n[Events]\nDialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,Hi\n")
        fc_ass = []
        fops._apply_overlays_and_subs([], fc_ass, "[cv]", 320, 240, {"subtitle": {"path": ass_path}}, self.tmp)
        self.assertEqual(len(fc_ass), 1)
        self.assertNotIn("force_style", fc_ass[0])

        fc_srt = []
        fops._apply_overlays_and_subs([], fc_srt, "[cv]", 320, 240, {"subtitle": {"path": self.srt, "fontSize": 30}}, self.tmp)
        self.assertEqual(len(fc_srt), 1)
        self.assertIn("FontSize=30", fc_srt[0])

        # 5) Media lock temizliği
        med._get_lock(med.WAVE_LOCKS, ("dummy_id", 0))
        self.assertIn(("dummy_id", 0), med.WAVE_LOCKS)
        med.clear_media_locks()
        self.assertNotIn(("dummy_id", 0), med.WAVE_LOCKS)

        # 6) Frontend relink modal & zero JSON.stringify in overlay preview
        with open(os.path.join(ROOT, "static", "modules", "overlays.js"), encoding="utf-8") as f:
            ov_src = f.read()
        self.assertIn("RT.ovRev", ov_src)
        self.assertNotIn("JSON.stringify([activeOv", ov_src)
        with open(os.path.join(ROOT, "static", "modules", "project.js"), encoding="utf-8") as f:
            proj_src = f.read()
        self.assertIn("showMissingMediaModal", proj_src)
        self.assertIn("api('/api/pending_files'", proj_src)

    def test_15_github_auto_updater(self):
        """GitHub Releases sürüm karşılaştırma, güvenilir URL, SHA-256 indirme doğrulaması ve HTTP uçları."""
        import hashlib
        import io
        import backend.updater as upd

        # 1) Sürüm karşılaştırma
        self.assertTrue(upd.is_newer("v1.0.1", "1.0.0"))
        self.assertTrue(upd.is_newer("v1.10.0", "1.2.0"))
        self.assertTrue(upd.is_newer("1.0.0", "1.0.0-beta"))
        self.assertFalse(upd.is_newer("v1.0.0", "1.0.0"))
        self.assertFalse(upd.is_newer("0.9.9", "1.0.0"))

        # 2) Güvenilir indirme adresi kontrolü
        self.assertTrue(upd.is_trusted_download_url("https://github.com/Nitoeus/Snipwave/releases/download/v1.1.0/Snipwave.exe"))
        self.assertTrue(upd.is_trusted_download_url("https://objects.githubusercontent.com/github-production-release-asset/foo"))
        self.assertFalse(upd.is_trusted_download_url("http://github.com/Nitoeus/Snipwave/releases/download/v1.1.0/Snipwave.exe"))
        self.assertFalse(upd.is_trusted_download_url("https://evil.example.com/Snipwave.exe"))

        # 3) Sahte release + indirme + SHA-256 doğrulama
        fake_exe = b"MZ" + (b"\x90" * 4096)
        good_sha = hashlib.sha256(fake_exe).hexdigest()
        sha_txt = f"{good_sha}  Snipwave.exe\n".encode("utf-8")

        class FakeResp(io.BytesIO):
            def __init__(self, data, url):
                super().__init__(data)
                self._url = url
                self.headers = {"Content-Length": str(len(data))}
            def geturl(self):
                return self._url
            def __enter__(self):
                return self
            def __exit__(self, *a):
                self.close()

        mgr = upd.UpdateManager(repo="Nitoeus/Snipwave")
        orig_dir = upd.UPDATES_DIR
        upd.UPDATES_DIR = os.path.join(self.tmp, "updates")
        try:
            st = mgr.check(force=True, fetcher=lambda repo: {
                "tag": "v9.9.9", "version": "9.9.9", "name": "Snipwave v9.9.9",
                "notes": "Yeni özellikler", "releaseUrl": "https://github.com/Nitoeus/Snipwave/releases/tag/v9.9.9",
                "publishedAt": "2026-12-09T00:00:00Z",
                "assetName": "Snipwave.exe",
                "assetUrl": "https://github.com/Nitoeus/Snipwave/releases/download/v9.9.9/Snipwave.exe",
                "assetSize": len(fake_exe),
                "sha256Url": "https://github.com/Nitoeus/Snipwave/releases/download/v9.9.9/SHA256SUMS.txt",
            })
            self.assertEqual(st["state"], "available")
            self.assertTrue(st["hasUpdate"])

            # Bozuk SHA-256 reddedilmeli
            bad_sha = ("0" * 64 + "  Snipwave.exe\n").encode("utf-8")
            mgr.start_download(opener=lambda u: FakeResp(bad_sha if "SHA256" in u else fake_exe, u))
            deadline = time.time() + 10
            while time.time() < deadline and mgr.status()["state"] == "downloading":
                time.sleep(0.05)
            self.assertEqual(mgr.status()["state"], "error")
            self.assertIn("SHA-256", mgr.status()["error"])

            # Doğru SHA-256 ile indirme başarılı olmalı
            mgr.start_download(opener=lambda u: FakeResp(sha_txt if "SHA256" in u else fake_exe, u))
            deadline = time.time() + 10
            while time.time() < deadline and mgr.status()["state"] == "downloading":
                time.sleep(0.05)
            st_done = mgr.status()
            self.assertEqual(st_done["state"], "ready", st_done.get("error"))
            self.assertTrue(os.path.isfile(st_done["downloadedPath"]))

            # Swap betiği geçerli komutlar içermeli
            bat = upd.build_swap_script(1234, r"C:\Apps\Snipwave.exe", st_done["downloadedPath"])
            self.assertIn("PID=1234", bat)
            self.assertIn('start "" "%TARGET%"', bat)
        finally:
            upd.UPDATES_DIR = orig_dir

        # 4) HTTP endpoint'leri ve yetki kontrolü
        code, raw = http_req(self.url + "api/update/status")
        self.assertEqual(code, 200)
        self.assertEqual(json.loads(raw)["currentVersion"], app.APP_VERSION)
        code, _ = http_req(self.url + "api/update/check", "POST", {})
        self.assertEqual(code, 403)
        code, _ = http_req(self.url + "api/update/download", "POST", {})
        self.assertEqual(code, 403)
        code, _ = http_req(self.url + "api/update/apply", "POST", {})
        self.assertEqual(code, 403)
        code, html_raw = http_req(self.url + "")
        html_txt = html_raw.decode("utf-8")
        self.assertIn('id="btnUpdate"', html_txt)
        self.assertIn("window.TOKEN = TOKEN", html_txt)
        self.assertIn("window.RAW_SYSLANG = RAW_SYSLANG", html_txt)
        code, upd_js = http_req(self.url + "static/modules/updater.js")
        self.assertEqual(code, 200)
        self.assertIn("openUpdateModal", upd_js.decode("utf-8"))


if __name__ == "__main__":
    unittest.main()
