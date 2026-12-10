"""Security helpers: strict YouTube URL parsing, filename sanitization, path confinement, origin checks."""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Iterable, Optional, Tuple
from urllib.parse import parse_qs, urlparse

from .errors import LocalGrabError

ALLOWED_YOUTUBE_HOSTS = frozenset({
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
})

VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
INVALID_FILENAME_CHARS_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
WHITESPACE_RE = re.compile(r"\s+")
WINDOWS_RESERVED_NAMES = frozenset({
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
})


def validate_youtube_url(url: str) -> Tuple[str, str]:
    """
    Strictly validate an https YouTube watch, youtu.be, or Shorts URL.
    Rejects non-https schemes, lookalike domains, playlists/channels, and arbitrary URLs.
    Returns (video_id, canonical_url).
    """
    if not isinstance(url, str) or not url.strip():
        raise LocalGrabError("INVALID_URL", "A YouTube video URL is required.")

    cleaned = url.strip()
    try:
        parsed = urlparse(cleaned)
    except Exception as exc:
        raise LocalGrabError("INVALID_URL", "Malformed URL.") from exc

    if parsed.scheme.lower() != "https":
        raise LocalGrabError("INVALID_URL", "Only https:// YouTube URLs are allowed.")

    if parsed.username or parsed.password:
        raise LocalGrabError("INVALID_URL", "URLs with embedded credentials are not allowed.")

    hostname = (parsed.hostname or "").lower()
    if hostname not in ALLOWED_YOUTUBE_HOSTS:
        raise LocalGrabError(
            "INVALID_URL",
            "Only youtube.com, m.youtube.com, music.youtube.com, or youtu.be URLs are allowed.",
        )

    path_parts = [p for p in parsed.path.split("/") if p]
    query = parse_qs(parsed.query)
    video_id: Optional[str] = None

    if hostname == "youtu.be":
        if len(path_parts) == 1:
            video_id = path_parts[0]
    else:
        if parsed.path in ("/watch", "/watch/"):
            v_vals = query.get("v")
            if v_vals and len(v_vals) == 1:
                video_id = v_vals[0]
        elif len(path_parts) == 2 and path_parts[0] in ("shorts", "embed", "live", "v"):
            video_id = path_parts[1]

    if not video_id or not VIDEO_ID_RE.match(video_id):
        raise LocalGrabError(
            "INVALID_URL",
            "URL must point to a single YouTube video (watch?v=, youtu.be/, or /shorts/).",
        )

    canonical = f"https://www.youtube.com/watch?v={video_id}"
    return video_id, canonical


def sanitize_filename(name: str, max_length: int = 150, fallback: str = "video") -> str:
    """
    Sanitize a filename or path segment for Windows, macOS, and Linux.
    Strips path separators, control characters, and reserved Windows device names.
    """
    if not isinstance(name, str):
        return fallback

    cleaned = INVALID_FILENAME_CHARS_RE.sub("_", name)
    cleaned = WHITESPACE_RE.sub(" ", cleaned).strip(" .")
    if not cleaned:
        return fallback

    stem = cleaned.split(".")[0].upper()
    if stem in WINDOWS_RESERVED_NAMES:
        cleaned = f"_{cleaned}"

    if len(cleaned) > max_length:
        cleaned = cleaned[:max_length].rstrip(" .")

    return cleaned or fallback


def sanitize_filename_template(template: Optional[str]) -> str:
    """
    Validate and sanitize a yt-dlp filename template so it cannot escape the download directory.
    """
    if not template or not isinstance(template, str) or not template.strip():
        return "%(title)s [%(id)s]"

    # Reject path separators or parent traversal in templates
    cleaned = template.strip().replace("\\", "_").replace("/", "_")
    while ".." in cleaned:
        cleaned = cleaned.replace("..", "_")
    cleaned = INVALID_FILENAME_CHARS_RE.sub("_", cleaned).strip(" .")
    return cleaned or "%(title)s [%(id)s]"


def resolve_safe_path(base_dir: Path, target: Path | str) -> Path:
    """
    Resolve `target` and verify it stays strictly within `base_dir`.
    Raises LocalGrabError('PATH_SECURITY_ERROR') on traversal attempts.
    """
    base_resolved = Path(base_dir).expanduser().resolve()
    target_path = Path(target).expanduser()
    if not target_path.is_absolute():
        target_resolved = (base_resolved / target_path).resolve()
    else:
        target_resolved = target_path.resolve()

    if target_resolved == base_resolved or base_resolved in target_resolved.parents:
        return target_resolved

    raise LocalGrabError(
        "PATH_SECURITY_ERROR",
        f"Path '{target}' escapes the configured download folder.",
    )


def get_default_download_dir() -> Path:
    """Return the default LocalGrab download directory (~/Downloads/LocalGrab)."""
    return (Path.home() / "Downloads" / "LocalGrab").resolve()


def resolve_download_dir(requested_dir: Optional[str] = None) -> Path:
    """
    Resolve and validate the download directory.
    If none is provided, returns ~/Downloads/LocalGrab.
    """
    if not requested_dir or not isinstance(requested_dir, str) or not requested_dir.strip():
        target = get_default_download_dir()
    else:
        raw = requested_dir.strip()
        if "\x00" in raw:
            raise LocalGrabError("PATH_SECURITY_ERROR", "Invalid null byte in download folder path.")
        target = Path(raw).expanduser().resolve()

    target.mkdir(parents=True, exist_ok=True)
    return target


def verify_caller_origin(argv: list[str], allowed_origins: Iterable[str]) -> Optional[str]:
    """
    Verify Chrome's caller origin passed as argv[1] (ignoring Windows --parent-window flags).
    Returns the matched origin string, or raises PermissionError if unauthorized.
    """
    allowed = set(allowed_origins)
    # Chrome passes the extension origin as the first positional arg after program name.
    # On Windows, Chrome also passes --parent-window=<handle>.
    positional = [arg for arg in argv[1:] if not arg.startswith("--")]
    if not positional:
        raise PermissionError("Missing caller origin argument from Chrome Native Messaging.")

    origin = positional[0].strip()
    if origin not in allowed:
        raise PermissionError(f"Unauthorized caller origin: {origin}")
    return origin


def parse_rate_limit(rate_limit: Optional[str | int | float]) -> Optional[int]:
    """Parse a human-readable rate limit like '2M', '500K', or '1048576' into bytes/sec."""
    if rate_limit is None or rate_limit == "":
        return None
    if isinstance(rate_limit, (int, float)):
        val = int(rate_limit)
        return val if val > 0 else None

    raw = str(rate_limit).strip().upper()
    if raw in ("NONE", "NULL", "UNLIMITED", "0"):
        return None

    match = re.match(r"^(\d+(?:\.\d+)?)\s*([KMG])?B?$", raw)
    if not match:
        raise LocalGrabError(
            "INVALID_REQUEST",
            f"Invalid rate limit '{rate_limit}'. Use values like '500K', '2M', or leave blank.",
        )

    num = float(match.group(1))
    unit = match.group(2)
    multiplier = {"K": 1024, "M": 1024**2, "G": 1024**3}.get(unit or "", 1)
    result = int(num * multiplier)
    return result if result > 0 else None

