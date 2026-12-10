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

