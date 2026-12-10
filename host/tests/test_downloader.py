"""Tests for DownloadManager queue, cancellation, live stream refusal, and error normalization (mocked yt-dlp)."""

import threading
import time
from pathlib import Path
from unittest.mock import MagicMock, patch

from localgrab_host.downloader import DownloadManager


def test_get_info_extracts_license_and_resolutions():
    events = []
    mgr = DownloadManager(emit_event=lambda n, d: events.append((n, d)))

    fake_info = {
        "id": "dQw4w9WgXcQ",
        "title": "Test Video",
        "channel": "Test Channel",
        "duration": 212,
        "thumbnail": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        "is_live": False,
        "license": "Creative Commons Attribution license (reuse allowed)",
        "formats": [
            {"height": 1080, "vcodec": "avc1"},
            {"height": 720, "vcodec": "avc1"},
            {"height": None, "vcodec": "none"},
        ],
    }

    mock_ydl = MagicMock()
    mock_ydl.__enter__.return_value = mock_ydl
    mock_ydl.extract_info.return_value = fake_info

    with patch("localgrab_host.downloader.YoutubeDL", return_value=mock_ydl):
        info = mgr.get_info("https://www.youtube.com/watch?v=dQw4w9WgXcQ")

    assert info["video_id"] == "dQw4w9WgXcQ"
    assert info["license"] == "Creative Commons Attribution license (reuse allowed)"
    assert info["resolutions"] == [1080, 720]
    assert info["is_live"] is False
    mgr.shutdown()


def test_live_stream_refused_cleanly(tmp_path: Path):
    events = []
    done = threading.Event()

    def on_event(name, data):
        events.append((name, data))
        if name in ("download_complete", "download_error", "download_cancelled"):
            done.set()

    mgr = DownloadManager(emit_event=on_event)

    mock_ydl = MagicMock()
    mock_ydl.__enter__.return_value = mock_ydl
    mock_ydl.extract_info.return_value = {"id": "live1234567", "title": "Live Now", "is_live": True}

    with patch("localgrab_host.downloader.YoutubeDL", return_value=mock_ydl):
        mgr.start_download({
            "job_id": "job-live",
            "video_id": "live1234567",
            "url": "https://www.youtube.com/watch?v=live1234567",
            "format_preset": "best_mp4",
            "resolution": None,
            "download_dir": str(tmp_path),
            "filename_template": "%(title)s [%(id)s]",
            "concurrency": 2,
        })
        assert done.wait(timeout=5)

    assert events[-1][0] == "download_error"
    assert events[-1][1]["error_code"] == "LIVE_STREAM_UNSUPPORTED"
    mgr.shutdown()


def test_cancel_mid_download_cleans_up_part_files(tmp_path: Path):
    events = []
    started = threading.Event()
    done = threading.Event()

    def on_event(name, data):
        events.append((name, data))
        if name in ("download_complete", "download_error", "download_cancelled"):
            done.set()

    mgr = DownloadManager(emit_event=on_event)

    # Create a fake .part file to verify cleanup
    part_file = tmp_path / "Test [abc12345678].mp4.part"
    part_file.write_bytes(b"partial")

    def fake_extract(url, download=False):
        if not download:
            return {"id": "abc12345678", "title": "Test", "is_live": False}
        # Simulate progress hook call while waiting for cancel
        hook = captured_opts["progress_hooks"][0]
        started.set()
        for _ in range(20):
            hook({"status": "downloading", "downloaded_bytes": 100, "total_bytes": 1000})
            time.sleep(0.05)
        return {"id": "abc12345678"}

    captured_opts = {}

    def ydl_factory(opts):
        captured_opts.update(opts)
        ydl = MagicMock()
        ydl.__enter__.return_value = ydl
        ydl.extract_info.side_effect = fake_extract
        return ydl

    with patch("localgrab_host.downloader.YoutubeDL", side_effect=ydl_factory):
        mgr.start_download({
            "job_id": "job-cancel",
            "video_id": "abc12345678",
            "url": "https://www.youtube.com/watch?v=abc12345678",
            "format_preset": "best_mp4",
            "resolution": None,
            "download_dir": str(tmp_path),
            "filename_template": "%(title)s [%(id)s]",
            "concurrency": 2,
        })
        assert started.wait(timeout=5)
        mgr.cancel("job-cancel")
        assert done.wait(timeout=5)

    assert events[-1][0] == "download_cancelled"
    assert not part_file.exists()
    mgr.shutdown()


def test_public_video_download_calls_extract_info_once(tmp_path: Path):
    events = []
    done = threading.Event()

    def on_event(name, data):
        events.append((name, data))
        if name in ("download_complete", "download_error", "download_cancelled"):
            done.set()

    mgr = DownloadManager(emit_event=on_event)
    call_count = 0

    def fake_extract(url, download=False):
        nonlocal call_count
        call_count += 1
        out = tmp_path / "Normal Video [vid12345678].mp4"
        if download:
            out.write_bytes(b"video-data")
        return {
            "id": "vid12345678",
            "title": "Normal Video",
            "channel": "Creator",
            "duration": 60,
            "is_live": False,
            "formats": [{"height": 720, "vcodec": "avc1"}],
        }

    def ydl_factory(opts):
        ydl = MagicMock()
        ydl.__enter__.return_value = ydl
        ydl.extract_info.side_effect = fake_extract
        ydl.prepare_filename.return_value = str(tmp_path / "Normal Video [vid12345678].mp4")
        return ydl

    with patch("localgrab_host.downloader.YoutubeDL", side_effect=ydl_factory):
        mgr.start_download({
            "job_id": "job-once",
            "video_id": "vid12345678",
            "url": "https://www.youtube.com/watch?v=vid12345678",
            "format_preset": "best_mp4",
            "resolution": None,
            "download_dir": str(tmp_path),
            "filename_template": "%(title)s [%(id)s]",
            "concurrency": 2,
        })
        assert done.wait(timeout=5)

    assert call_count == 1
    assert events[-1][0] == "download_complete"
    assert events[-1][1]["file_path"] == str((tmp_path / "Normal Video [vid12345678].mp4").resolve())
    mgr.shutdown()


def test_get_info_ttl_cache_reused_by_run_job(tmp_path: Path):
    events = []
    done = threading.Event()

    def on_event(name, data):
        events.append((name, data))
        if name in ("download_complete", "download_error", "download_cancelled"):
            done.set()

    mgr = DownloadManager(emit_event=on_event, info_cache_ttl=60.0)
    calls = []

    def fake_extract(url, download=False):
        calls.append(download)
        if download:
            (tmp_path / "Cached [cac12345678].mp4").write_bytes(b"ok")
        return {
            "id": "cac12345678",
            "title": "Cached",
            "channel": "Ch",
            "duration": 10,
            "is_live": False,
            "formats": [{"height": 1080, "vcodec": "avc1"}],
        }

    def ydl_factory(opts):
        ydl = MagicMock()
        ydl.__enter__.return_value = ydl
        ydl.extract_info.side_effect = fake_extract
        ydl.prepare_filename.return_value = str(tmp_path / "Cached [cac12345678].mp4")
        return ydl

    with patch("localgrab_host.downloader.YoutubeDL", side_effect=ydl_factory):
        first = mgr.get_info("https://www.youtube.com/watch?v=cac12345678")
        second = mgr.get_info("https://www.youtube.com/watch?v=cac12345678")
        assert first["cached"] is False
        assert second["cached"] is True

        mgr.start_download({
            "job_id": "job-cached",
            "video_id": "cac12345678",
            "url": "https://www.youtube.com/watch?v=cac12345678",
            "format_preset": "best_mp4",
            "resolution": None,
            "download_dir": str(tmp_path),
            "filename_template": "%(title)s [%(id)s]",
            "concurrency": 2,
        })
        assert done.wait(timeout=5)

    # 1 from initial get_info (False) + 1 from download (True); second get_info hit cache
    assert calls == [False, True]
    assert events[-1][0] == "download_complete"
    mgr.shutdown()


def test_cookie_read_error_retries_without_cookies(tmp_path: Path):
    events = []
    done = threading.Event()

    def on_event(name, data):
        events.append((name, data))
        if name in ("download_complete", "download_error", "download_cancelled"):
            done.set()

    mgr = DownloadManager(emit_event=on_event)
    seen_cookie_opts = []

    def ydl_factory(opts):
        seen_cookie_opts.append(opts.get("cookiesfrombrowser"))
        ydl = MagicMock()
        ydl.__enter__.return_value = ydl
        if opts.get("cookiesfrombrowser"):
            ydl.extract_info.side_effect = Exception("\x1b[0;31mERROR:\x1b[0m Could not copy Chrome cookie database.")
        else:
            def ok_extract(url, download=False):
                (tmp_path / "Fallback [fbk12345678].mp4").write_bytes(b"ok")
                return {"id": "fbk12345678", "title": "Fallback", "is_live": False}
            ydl.extract_info.side_effect = ok_extract
            ydl.prepare_filename.return_value = str(tmp_path / "Fallback [fbk12345678].mp4")
        return ydl

    with patch("localgrab_host.downloader.YoutubeDL", side_effect=ydl_factory):
        mgr.start_download({
            "job_id": "job-ck-fallback",
            "video_id": "fbk12345678",
            "url": "https://www.youtube.com/watch?v=fbk12345678",
            "format_preset": "best_mp4",
            "resolution": None,
            "download_dir": str(tmp_path),
            "filename_template": "%(title)s [%(id)s]",
            "concurrency": 2,
            "cookies_from_browser": "chrome",
        })
        assert done.wait(timeout=5)

    assert seen_cookie_opts == [("chrome",), None]
    assert events[-1][0] == "download_complete"
    assert "without cookies" in (events[-1][1]["warning"] or "").lower()
    mgr.shutdown()


def test_cancel_custom_template_cleans_temp_dir(tmp_path: Path):
    events = []
    started = threading.Event()
    done = threading.Event()

    def on_event(name, data):
        events.append((name, data))
        if name in ("download_complete", "download_error", "download_cancelled"):
            done.set()

    mgr = DownloadManager(emit_event=on_event)
    captured_temp_dir = []

    def fake_extract(url, download=False):
        temp_dir = Path(captured_opts["paths"]["temp"])
        captured_temp_dir.append(temp_dir)
        (temp_dir / "CustomTitle.mp4.part").write_bytes(b"partial")
        hook = captured_opts["progress_hooks"][0]
        started.set()
        for _ in range(20):
            hook({"status": "downloading", "downloaded_bytes": 50, "total_bytes": 500})
            time.sleep(0.05)
        return {"id": "cst12345678"}

    captured_opts = {}

    def ydl_factory(opts):
        captured_opts.update(opts)
        ydl = MagicMock()
        ydl.__enter__.return_value = ydl
        ydl.extract_info.side_effect = fake_extract
        return ydl

    with patch("localgrab_host.downloader.YoutubeDL", side_effect=ydl_factory):
        mgr.start_download({
            "job_id": "job-custom-tpl",
            "video_id": "cst12345678",
            "url": "https://www.youtube.com/watch?v=cst12345678",
            "format_preset": "best_mp4",
            "resolution": None,
            "download_dir": str(tmp_path),
            "filename_template": "%(title)s",
            "concurrency": 2,
        })
        assert started.wait(timeout=5)
        mgr.cancel("job-custom-tpl")
        assert done.wait(timeout=5)

    assert events[-1][0] == "download_cancelled"
    assert captured_temp_dir and not captured_temp_dir[0].exists()
    mgr.shutdown()


def test_ansi_stripping_and_error_classification():
    from localgrab_host.errors import classify_ytdlp_error, strip_ansi

    raw = "\x1b[0;31mERROR:\x1b[0m Sign in to confirm you're not a bot"
    assert strip_ansi(raw) == "ERROR: Sign in to confirm you're not a bot"
    err = classify_ytdlp_error(Exception(raw))
    assert err.code == "BOT_CHECK"

    js_err = classify_ytdlp_error(Exception("No supported JavaScript runtime could be found"))
    assert js_err.code == "JS_RUNTIME_MISSING"

    ck_err = classify_ytdlp_error(Exception("Could not copy Chrome cookie database"))
    assert ck_err.code == "COOKIE_READ_ERROR"


