"""Normalized error types and yt-dlp error classification."""

from __future__ import annotations


class LocalGrabError(Exception):
    """Base error with a machine-readable protocol error code."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class DownloadCancelled(LocalGrabError):
    """Raised inside yt-dlp progress hooks when a job is cancelled."""

    def __init__(self, message: str = "Download cancelled by user.") -> None:
        super().__init__("CANCELLED", message)


def classify_ytdlp_error(exc: Exception) -> LocalGrabError:
    """Map a raw yt-dlp or OS exception to a normalized LocalGrabError."""
    if isinstance(exc, LocalGrabError):
        return exc

    msg = str(exc) or exc.__class__.__name__
    lower = msg.lower()

    if "live" in lower and ("stream" in lower or "is_live" in lower or "cannot be downloaded" in lower):
        return LocalGrabError("LIVE_STREAM_UNSUPPORTED", "Live streams cannot be downloaded.")

    if any(
        term in lower
        for term in (
            "confirm you're not a bot",
            "confirm you\u2019re not a bot",
            "sign in to confirm",
            "login_required",
        )
    ):
        return LocalGrabError(
            "YOUTUBE_AUTH_REQUIRED",
            "YouTube requested bot verification or sign-in. You can opt in to browser cookies in Settings or check Doctor.",
        )

    if any(term in lower for term in ("age restricted", "age-restricted", "confirm your age", "sign in to confirm your age")):
        return LocalGrabError(
            "AGE_RESTRICTED",
            "This video is age-restricted and requires sign-in verification.",
        )

    if "private video" in lower or "members-only" in lower or "members only" in lower:
        return LocalGrabError(
            "PRIVATE_VIDEO",
            "This video is private or members-only and cannot be downloaded.",
        )

    if any(term in lower for term in ("video unavailable", "this video is unavailable", "not available")):
        return LocalGrabError(
            "VIDEO_UNAVAILABLE",
            "This video is unavailable on YouTube.",
        )

    if any(term in lower for term in ("requested format is not available", "requested format not available", "no video formats")):
        return LocalGrabError(
            "FORMAT_UNAVAILABLE",
            "The requested quality or format is not available for this video.",
        )

    if "no supported javascript runtime" in lower or "js runtime" in lower:
        return LocalGrabError(
            "JS_RUNTIME_MISSING",
            "A JavaScript runtime (Deno or Node.js) is required by yt-dlp for YouTube extraction. Check Setup/Doctor.",
        )

    if "ffmpeg" in lower:
        if "not found" in lower or "not installed" in lower:
            return LocalGrabError(
                "FFMPEG_MISSING",
                "FFmpeg is required for merging streams or extracting audio. Check Setup/Doctor.",
            )
        return LocalGrabError(
            "FFMPEG_ERROR",
            f"FFmpeg failed while processing media: {msg}",
        )

    if any(term in lower for term in ("timed out", "connection", "network", "http error", "urlopen error", "ssl:")):
        return LocalGrabError(
            "NETWORK_ERROR",
            "A network error occurred while communicating with YouTube.",
        )

    return LocalGrabError("DOWNLOAD_ERROR", f"Download failed: {msg}")

