"""Environment diagnostics (Doctor), yt-dlp updater, and OS folder opener."""

from __future__ import annotations

import importlib
import importlib.util
import os
import platform
import shutil
import socket
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

from .errors import LocalGrabError
from .security import resolve_download_dir, resolve_safe_path

JS_RUNTIME_BINARIES = {
    "deno": "deno",
    "node": "node",
    "quickjs": "qjs",
    "bun": "bun",
}


def detect_js_runtimes() -> List[str]:
    """Return a list of yt-dlp supported JS runtime names found on PATH."""
    found: List[str] = []
    for runtime_name, binary in JS_RUNTIME_BINARIES.items():
        if shutil.which(binary):
            found.append(runtime_name)
    return found


def detect_po_token_provider() -> Dict[str, Any]:
    """
    Detect an optional local PO-token provider server (e.g. bgutil-ytdlp-pot-provider).
    Uses a fast local TCP check without making external requests.
    """
    url = os.environ.get("POT_PROVIDER_URL") or os.environ.get("BGUTIL_POT_PROVIDER_URL") or "http://127.0.0.1:4416"
    configured = bool(os.environ.get("POT_PROVIDER_URL") or os.environ.get("BGUTIL_POT_PROVIDER_URL"))
    parsed = urlparse(url)
    host = parsed.hostname or "127.0.0.1"
    port = parsed.port or (443 if parsed.scheme == "https" else 80)

    reachable = False
    if host in ("127.0.0.1", "localhost", "::1"):
        try:
            with socket.create_connection((host, port), timeout=0.4):
                reachable = True
        except OSError:
            reachable = False

    return {
        "configured": configured,
        "reachable": reachable,
        "url": url,
    }


def get_ytdlp_version() -> Optional[str]:
    try:
        import yt_dlp.version  # type: ignore

        return getattr(yt_dlp.version, "__version__", None)
    except Exception:
        return None


def run_doctor() -> Dict[str, Any]:
    """Inspect Python, yt-dlp, yt-dlp-ejs, FFmpeg, JS runtimes, and optional PO-token provider."""
    ffmpeg_path = shutil.which("ffmpeg")
    ffprobe_path = shutil.which("ffprobe")
    js_runtimes = detect_js_runtimes()
    ejs_installed = importlib.util.find_spec("yt_dlp_ejs") is not None

    return {
        "python_version": platform.python_version(),
        "platform": platform.system(),
        "ytdlp_version": get_ytdlp_version(),
        "ytdlp_ejs_installed": ejs_installed,
        "ffmpeg_available": ffmpeg_path is not None,
        "ffmpeg_path": ffmpeg_path,
        "ffprobe_available": ffprobe_path is not None,
        "js_runtimes": js_runtimes,
        "po_token_provider": detect_po_token_provider(),
        "default_download_dir": str(resolve_download_dir(None)),
    }


def update_ytdlp() -> Dict[str, Any]:
    """Upgrade yt-dlp in the current Python environment using pip (no shell=True)."""
    prev_version = get_ytdlp_version()
    cmd = [sys.executable, "-m", "pip", "install", "--upgrade", "yt-dlp"]
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        timeout=180,
        shell=False,
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "pip upgrade failed").strip()
        raise LocalGrabError("DOWNLOAD_ERROR", f"Failed to update yt-dlp: {err[-400:]}")

    # Reload yt_dlp.version so the running process reports the updated version
    try:
        import yt_dlp.version  # type: ignore

        importlib.reload(yt_dlp.version)
    except Exception:
        pass

    curr_version = get_ytdlp_version()
    return {
        "updated": True,
        "previous_version": prev_version,
        "current_version": curr_version,
        "output": (proc.stdout or "").strip()[-500:],
    }


def open_folder(target_path: str, download_dir: Optional[str] = None) -> Dict[str, Any]:
    """
    Open the containing folder (and highlight the file if it exists) in the OS file manager.
    Confines the target to the configured download directory.
    """
    base_dir = resolve_download_dir(download_dir)
    safe_target = resolve_safe_path(base_dir, target_path)

    system = platform.system()
    if system == "Windows":
        if safe_target.is_file():
            subprocess.Popen(["explorer", "/select,", str(safe_target)], shell=False)
        else:
            folder = safe_target if safe_target.is_dir() else safe_target.parent
            subprocess.Popen(["explorer", str(folder)], shell=False)
    elif system == "Darwin":
        if safe_target.is_file():
            subprocess.Popen(["open", "-R", str(safe_target)], shell=False)
        else:
            folder = safe_target if safe_target.is_dir() else safe_target.parent
            subprocess.Popen(["open", str(folder)], shell=False)
    else:
        folder = safe_target.parent if safe_target.is_file() else safe_target
        if not folder.exists():
            folder = base_dir
        subprocess.Popen(["xdg-open", str(folder)], shell=False)

    return {"opened": True, "path": str(safe_target)}

