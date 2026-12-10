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
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

from .constants import ACCOUNT_COOKIE_FILE
from .errors import LocalGrabError
from .security import resolve_download_dir, resolve_safe_path

JS_RUNTIME_BINARIES = {
    "deno": "deno",
    "node": "node",
    "quickjs": "qjs",
    "bun": "bun",
}


def _get_binary_version(binary_path: str) -> Optional[str]:
    """Run `<binary> --version` safely to inspect runtime version."""
    try:
        proc = subprocess.run(
            [binary_path, "--version"],
            capture_output=True,
            text=True,
            timeout=3,
            shell=False,
        )
        if proc.returncode == 0:
            first_line = (proc.stdout or proc.stderr or "").strip().splitlines()[0]
            return first_line[:80]
    except Exception:
        pass
    return None


def detect_js_runtimes() -> List[str]:
    """Return a list of yt-dlp supported JS runtime names found on PATH."""
    found: List[str] = []
    for runtime_name, binary in JS_RUNTIME_BINARIES.items():
        if shutil.which(binary):
            found.append(runtime_name)
    return found


def detect_js_runtime_details() -> List[Dict[str, Optional[str]]]:
    """Return presence, path, and version for installed JS runtimes."""
    details: List[Dict[str, Optional[str]]] = []
    for runtime_name, binary in JS_RUNTIME_BINARIES.items():
        path = shutil.which(binary)
        if path:
            details.append({
                "name": runtime_name,
                "path": path,
                "version": _get_binary_version(path),
            })
    return details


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


def get_ejs_version() -> Optional[str]:
    try:
        import yt_dlp_ejs  # type: ignore

        return getattr(yt_dlp_ejs, "__version__", None) or "installed"
    except Exception:
        return None


def _build_fixes(
    ytdlp_version: Optional[str],
    ejs_installed: bool,
    ffmpeg_ok: bool,
    js_details: List[Dict[str, Optional[str]]],
    po_info: Dict[str, Any],
) -> List[Dict[str, str]]:
    """Return actionable per-check status and fix instructions."""
    system = platform.system()
    fixes: List[Dict[str, str]] = []

    if not ytdlp_version:
        fixes.append({
            "item": "yt-dlp",
            "status": "missing",
            "fix": "Click 'Update yt-dlp' in Doctor or run: pip install -U yt-dlp",
        })
    elif not ejs_installed:
        fixes.append({
            "item": "yt-dlp-ejs (challenge scripts)",
            "status": "missing",
            "fix": "Click 'Update yt-dlp' in Doctor or run: pip install -U yt-dlp[default]",
        })

    if not js_details:
        cmd = (
            "winget install DenoLand.Deno (or OpenJS.NodeJS.LTS)"
            if system == "Windows"
            else "brew install deno (or node)"
            if system == "Darwin"
            else "curl -fsSL https://deno.land/install.sh | sh"
        )
        fixes.append({
            "item": "JS Runtime (Deno / Node)",
            "status": "missing",
            "fix": f"Install Deno or Node.js and restart Chrome: {cmd}",
        })

    if not ffmpeg_ok:
        cmd = (
            "winget install Gyan.FFmpeg"
            if system == "Windows"
            else "brew install ffmpeg"
            if system == "Darwin"
            else "sudo apt install ffmpeg"
        )
        fixes.append({
            "item": "FFmpeg",
            "status": "missing",
            "fix": f"Install FFmpeg for 1080p+/4K MP4 merging and M4A/MP3 audio: {cmd}",
        })

    if not po_info.get("reachable"):
        fixes.append({
            "item": "bgutil PO-Token Provider (optional)",
            "status": "optional",
            "fix": "Optional: run bgutil-ytdlp-pot-provider on 127.0.0.1:4416 only if YouTube rate-limits your IP.",
        })

    return fixes


def run_doctor() -> Dict[str, Any]:
    """Inspect Python, yt-dlp, yt-dlp-ejs, FFmpeg, JS runtimes, PO-token provider, and account status."""
    ffmpeg_path = shutil.which("ffmpeg")
    ffprobe_path = shutil.which("ffprobe")
    js_details = detect_js_runtime_details()
    js_runtimes = [d["name"] for d in js_details if d["name"]]
    ejs_installed = importlib.util.find_spec("yt_dlp_ejs") is not None
    ejs_version = get_ejs_version() if ejs_installed else None
    ytdlp_version = get_ytdlp_version()
    po_info = detect_po_token_provider()

    return {
        "python_version": platform.python_version(),
        "platform": platform.system(),
        "ytdlp_version": ytdlp_version,
        "ytdlp_ejs_installed": ejs_installed,
        "ytdlp_ejs_version": ejs_version,
        "ffmpeg_available": ffmpeg_path is not None,
        "ffmpeg_path": ffmpeg_path,
        "ffprobe_available": ffprobe_path is not None,
        "js_runtimes": js_runtimes,
        "js_runtime_details": js_details,
        "po_token_provider": po_info,
        "account_connected": ACCOUNT_COOKIE_FILE.exists(),
        "default_download_dir": str(resolve_download_dir(None)),
        "fixes": _build_fixes(ytdlp_version, ejs_installed, ffmpeg_path is not None, js_details, po_info),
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
    Validates target_path against the job's recorded download_dir.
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
