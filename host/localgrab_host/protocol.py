"""Versioned protocol schema and input validation for Vidora Native Messaging."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, Optional

from .constants import (
    PROTOCOL_VERSION,
    SUPPORTED_COOKIES_BROWSERS,
    SUPPORTED_PRESETS,
    SUPPORTED_RESOLUTIONS,
)
from .errors import LocalGrabError
from .security import parse_rate_limit, sanitize_filename_template, validate_youtube_url

VALID_COMMANDS = frozenset({
    "ping",
    "get_info",
    "list_formats",
    "start_download",
    "cancel",
    "get_status",
    "update_ytdlp",
    "open_folder",
    "doctor",
    "save_account_cookies",
    "disconnect_account",
    "account_status",
})


@dataclass(frozen=True)
class ValidatedRequest:
    version: int
    req_id: str
    cmd_type: str
    payload: Dict[str, Any]


def validate_request(raw: Any) -> ValidatedRequest:
    """Validate an inbound extension->host JSON message against Protocol v1."""
    if not isinstance(raw, dict):
        raise LocalGrabError("INVALID_REQUEST", "Request must be a JSON object.")

    version = raw.get("version")
    if version != PROTOCOL_VERSION:
        raise LocalGrabError(
            "UNSUPPORTED_VERSION",
            f"Unsupported protocol version '{version}'. Expected {PROTOCOL_VERSION}.",
        )

    req_id = raw.get("id")
    if not isinstance(req_id, str) or not req_id.strip():
        raise LocalGrabError("INVALID_REQUEST", "Request 'id' must be a non-empty string.")

    cmd_type = raw.get("type")
    if not isinstance(cmd_type, str) or cmd_type not in VALID_COMMANDS:
        raise LocalGrabError("UNKNOWN_COMMAND", f"Unknown command type '{cmd_type}'.")

    payload = raw.get("payload")
    if payload is None:
        payload = {}
    if not isinstance(payload, dict):
        raise LocalGrabError("INVALID_REQUEST", "Request 'payload' must be a JSON object.")

    cleaned_payload = _validate_command_payload(cmd_type, payload)
    return ValidatedRequest(
        version=version,
        req_id=req_id.strip(),
        cmd_type=cmd_type,
        payload=cleaned_payload,
    )


def _validate_cookies_browser(value: Any) -> Optional[str]:
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise LocalGrabError("INVALID_REQUEST", "cookies_from_browser must be a string or null.")
    browser = value.strip().lower()
    if browser not in SUPPORTED_COOKIES_BROWSERS:
        raise LocalGrabError(
            "INVALID_REQUEST",
            f"Unsupported browser '{browser}' for cookies. Allowed: {', '.join(SUPPORTED_COOKIES_BROWSERS)}.",
        )
    return browser


def _validate_command_payload(cmd_type: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    if cmd_type in ("ping", "doctor", "update_ytdlp", "disconnect_account", "account_status"):
        return {}

    if cmd_type == "save_account_cookies":
        cookies_txt = payload.get("cookies_txt")
        if not isinstance(cookies_txt, str) or not cookies_txt.strip():
            raise LocalGrabError("INVALID_REQUEST", "cookies_txt must be a non-empty Netscape cookie string.")
        if len(cookies_txt.encode("utf-8")) > 5 * 1024 * 1024:
            raise LocalGrabError("INVALID_REQUEST", "cookies_txt exceeds 5 MiB limit.")
        return {"cookies_txt": cookies_txt}

    if cmd_type in ("get_info", "list_formats"):
        _, canonical_url = validate_youtube_url(payload.get("url", ""))
        return {
            "url": canonical_url,
            "cookies_from_browser": _validate_cookies_browser(payload.get("cookies_from_browser")),
            "use_account_cookies": bool(payload.get("use_account_cookies", False)),
        }

    if cmd_type == "start_download":
        video_id, canonical_url = validate_youtube_url(payload.get("url", ""))

        preset = payload.get("format_preset", "best_mp4")
        if preset not in SUPPORTED_PRESETS:
            raise LocalGrabError(
                "INVALID_REQUEST",
                f"Invalid format_preset '{preset}'. Expected one of {', '.join(SUPPORTED_PRESETS)}.",
            )

        resolution = payload.get("resolution")
        if preset == "video_resolution":
            try:
                resolution = int(resolution)
            except (TypeError, ValueError) as exc:
                raise LocalGrabError(
                    "INVALID_REQUEST",
                    f"Resolution is required for 'video_resolution' ({SUPPORTED_RESOLUTIONS}).",
                ) from exc
            if resolution not in SUPPORTED_RESOLUTIONS:
                raise LocalGrabError(
                    "INVALID_REQUEST",
                    f"Unsupported resolution {resolution}p. Allowed: {SUPPORTED_RESOLUTIONS}.",
                )
        else:
            resolution = None

        concurrency = payload.get("concurrency", 2)
        try:
            concurrency = int(concurrency)
        except (TypeError, ValueError) as exc:
            raise LocalGrabError("INVALID_REQUEST", "concurrency must be an integer between 1 and 4.") from exc
        if concurrency < 1 or concurrency > 4:
            raise LocalGrabError("INVALID_REQUEST", "concurrency must be between 1 and 4.")

        subtitle_lang = payload.get("subtitle_lang", "en")
        if not isinstance(subtitle_lang, str) or not subtitle_lang.strip():
            subtitle_lang = "en"
        subtitle_lang = subtitle_lang.strip()[:16]

        job_id = payload.get("job_id")
        if job_id is not None and (not isinstance(job_id, str) or not job_id.strip()):
            raise LocalGrabError("INVALID_REQUEST", "job_id must be a non-empty string if provided.")

        download_dir = payload.get("download_dir")
        if download_dir is not None and not isinstance(download_dir, str):
            raise LocalGrabError("INVALID_REQUEST", "download_dir must be a string.")

        return {
            "job_id": job_id.strip() if isinstance(job_id, str) else None,
            "video_id": video_id,
            "url": canonical_url,
            "format_preset": preset,
            "resolution": resolution,
            "download_subtitles": bool(payload.get("download_subtitles", False)),
            "subtitle_lang": subtitle_lang,
            "download_thumbnail": bool(payload.get("download_thumbnail", False)),
            "download_dir": download_dir.strip() if isinstance(download_dir, str) else None,
            "filename_template": sanitize_filename_template(payload.get("filename_template")),
            "rate_limit": parse_rate_limit(payload.get("rate_limit")),
            "concurrency": concurrency,
            "cookies_from_browser": _validate_cookies_browser(payload.get("cookies_from_browser")),
            "use_account_cookies": bool(payload.get("use_account_cookies", False)),
        }

    if cmd_type == "cancel":
        job_id = payload.get("job_id")
        if not isinstance(job_id, str) or not job_id.strip():
            raise LocalGrabError("INVALID_REQUEST", "cancel requires a non-empty 'job_id'.")
        return {"job_id": job_id.strip()}

    if cmd_type == "get_status":
        job_id = payload.get("job_id")
        if job_id is not None and (not isinstance(job_id, str) or not job_id.strip()):
            raise LocalGrabError("INVALID_REQUEST", "get_status 'job_id' must be a non-empty string if provided.")
        return {"job_id": job_id.strip() if isinstance(job_id, str) else None}

    if cmd_type == "open_folder":
        path = payload.get("path")
        if not isinstance(path, str) or not path.strip():
            raise LocalGrabError("INVALID_REQUEST", "open_folder requires a non-empty 'path'.")
        download_dir = payload.get("download_dir")
        if download_dir is not None and not isinstance(download_dir, str):
            raise LocalGrabError("INVALID_REQUEST", "download_dir must be a string.")
        return {
            "path": path.strip(),
            "download_dir": download_dir.strip() if isinstance(download_dir, str) else None,
        }

    return {}


def make_response(req_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "version": PROTOCOL_VERSION,
        "id": req_id,
        "ok": True,
        "type": "response",
        "data": data,
    }


def make_error(req_id: Optional[str], code: str, message: str) -> Dict[str, Any]:
    return {
        "version": PROTOCOL_VERSION,
        "id": req_id,
        "ok": False,
        "type": "error",
        "error": {
            "code": code,
            "message": message,
        },
    }


def make_event(event_name: str, data: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "version": PROTOCOL_VERSION,
        "id": None,
        "type": "event",
        "event": event_name,
        "data": data,
    }
