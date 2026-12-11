"""Main entry point for the Vidora Chrome Native Messaging Host."""

from __future__ import annotations

import json
import logging
import os
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any, Dict, Iterable, Optional

from .constants import (
    ACCOUNT_COOKIE_FILE,
    DEFAULT_ALLOWED_ORIGINS,
    HOST_VERSION,
    PROTOCOL_VERSION,
    VIDORA_DATA_DIR,
    YTDLP_OVERRIDE_DIR,
)

# Prefer runtime-updated yt-dlp/yt-dlp-ejs stored in user-writable ~/.vidora/yt_dlp_override
if YTDLP_OVERRIDE_DIR.exists() and str(YTDLP_OVERRIDE_DIR) not in sys.path:
    sys.path.insert(0, str(YTDLP_OVERRIDE_DIR))
from .doctor import open_folder, run_doctor, update_ytdlp
from .downloader import DownloadManager
from .errors import LocalGrabError
from .framing import FramingError, read_message, write_message
from .protocol import make_error, make_event, make_response, validate_request
from .security import verify_caller_origin

FAST_CONTROL_COMMANDS = frozenset({
    "ping",
    "cancel",
    "get_status",
    "account_status",
    "disconnect_account",
})


def setup_logging() -> logging.Logger:
    """Configure logging strictly to file and stderr (never stdout)."""
    root = logging.getLogger("vidora")
    root.setLevel(logging.INFO)
    if not root.handlers:
        fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s")
        stderr_handler = logging.StreamHandler(sys.stderr)
        stderr_handler.setFormatter(fmt)
        root.addHandler(stderr_handler)
        try:
            log_dir = VIDORA_DATA_DIR / "logs"
            log_dir.mkdir(parents=True, exist_ok=True)
            log_file = log_dir / "host.log"
            file_handler = RotatingFileHandler(
                log_file, maxBytes=2 * 1024 * 1024, backupCount=3, encoding="utf-8"
            )
            file_handler.setFormatter(fmt)
            root.addHandler(file_handler)
        except OSError:
            pass
    return root


def load_allowed_origins() -> Iterable[str]:
    """Load allowed_origins from adjacent com.vidora.host.json (or legacy manifest) if present."""
    base = Path(__file__).resolve().parent.parent
    for name in ("com.vidora.host.json", "com.localgrab.host.json"):
        manifest_path = base / name
        if manifest_path.exists():
            try:
                data = json.loads(manifest_path.read_text(encoding="utf-8"))
                origins = data.get("allowed_origins")
                if isinstance(origins, list) and origins:
                    return [str(o) for o in origins]
            except Exception:
                pass
    return DEFAULT_ALLOWED_ORIGINS


def save_account_cookies(cookies_txt: str, cookie_path: Path = ACCOUNT_COOKIE_FILE) -> Dict[str, Any]:
    """Store optional account cookies in a private owner-only file. Never logs cookie contents."""
    cookie_path.parent.mkdir(parents=True, exist_ok=True)
    cookie_path.write_text(cookies_txt, encoding="utf-8")
    try:
        os.chmod(cookie_path, 0o600)
    except OSError:
        pass
    return {"connected": True}


def disconnect_account(cookie_path: Path = ACCOUNT_COOKIE_FILE) -> Dict[str, Any]:
    """Delete stored account cookie file."""
    try:
        cookie_path.unlink(missing_ok=True)
    except OSError as exc:
        raise LocalGrabError("IO_ERROR", f"Failed to remove stored cookies: {exc}") from exc
    return {"connected": False}


def handle_message(
    raw_msg: Any,
    manager: DownloadManager,
    cookie_path: Path = ACCOUNT_COOKIE_FILE,
) -> Dict[str, Any]:
    """Validate and dispatch a single inbound request message."""
    req_id: Optional[str] = raw_msg.get("id") if isinstance(raw_msg, dict) else None
    try:
        req = validate_request(raw_msg)
        req_id = req.req_id
        p = req.payload

        if req.cmd_type == "ping":
            return make_response(req_id, {
                "pong": True,
                "protocol_version": PROTOCOL_VERSION,
                "host_version": HOST_VERSION,
            })
        if req.cmd_type == "doctor":
            return make_response(req_id, run_doctor())
        if req.cmd_type == "get_info":
            return make_response(
                req_id,
                manager.get_info(
                    p["url"],
                    cookies_from_browser=p.get("cookies_from_browser"),
                    use_account_cookies=bool(p.get("use_account_cookies", False)),
                ),
            )
        if req.cmd_type == "list_formats":
            return make_response(
                req_id,
                manager.list_formats(
                    p["url"],
                    cookies_from_browser=p.get("cookies_from_browser"),
                    use_account_cookies=bool(p.get("use_account_cookies", False)),
                ),
            )
        if req.cmd_type == "start_download":
            return make_response(req_id, {"job": manager.start_download(p)})
        if req.cmd_type == "cancel":
            return make_response(req_id, manager.cancel(p["job_id"]))
        if req.cmd_type == "get_status":
            return make_response(req_id, manager.get_status(p.get("job_id")))
        if req.cmd_type == "update_ytdlp":
            return make_response(req_id, update_ytdlp())
        if req.cmd_type == "open_folder":
            return make_response(req_id, open_folder(p["path"], download_dir=p.get("download_dir")))
        if req.cmd_type == "save_account_cookies":
            return make_response(req_id, save_account_cookies(p["cookies_txt"], cookie_path=cookie_path))
        if req.cmd_type == "disconnect_account":
            return make_response(req_id, disconnect_account(cookie_path=cookie_path))
        if req.cmd_type == "account_status":
            return make_response(req_id, {"connected": cookie_path.exists()})

        raise LocalGrabError("UNKNOWN_COMMAND", f"Unhandled command: {req.cmd_type}")

    except LocalGrabError as err:
        return make_error(req_id, err.code, err.message)
    except Exception as exc:
        logging.getLogger("vidora.host").exception("Unhandled host error")
        return make_error(req_id, "DOWNLOAD_ERROR", str(exc))


def main(argv: Optional[list[str]] = None) -> int:
    # Reserve raw binary stdout for native messaging and redirect sys.stdout to stderr
    binary_stdout = sys.stdout.buffer
    binary_stdin = sys.stdin.buffer
    sys.stdout = sys.stderr

    log = setup_logging()
    args = argv if argv is not None else sys.argv

    try:
        origin = verify_caller_origin(args, load_allowed_origins())
        log.info("Vidora host started for origin: %s", origin)
    except PermissionError as exc:
        log.error("Origin verification failed: %s", exc)
        return 1

    write_lock = threading.Lock()

    def safe_write(payload: Dict[str, Any]) -> None:
        with write_lock:
            write_message(binary_stdout, payload)

    def emit_event(event_name: str, data: Dict[str, Any]) -> None:
        try:
            safe_write(make_event(event_name, data))
        except Exception as exc:
            log.warning("Failed writing event %s: %s", event_name, exc)

    manager = DownloadManager(emit_event=emit_event)
    request_executor = ThreadPoolExecutor(max_workers=6, thread_name_prefix="vidora-req")

    def dispatch(raw_msg: Any) -> None:
        response = handle_message(raw_msg, manager)
        try:
            safe_write(response)
        except Exception as exc:
            log.warning("Failed writing response: %s", exc)

    try:
        while True:
            try:
                raw_msg = read_message(binary_stdin)
            except FramingError as fe:
                log.error("Framing error: %s", fe)
                safe_write(make_error(None, "INVALID_REQUEST", str(fe)))
                break

            if raw_msg is None:
                log.info("EOF received on stdin; shutting down cleanly.")
                break

            cmd_type = raw_msg.get("type") if isinstance(raw_msg, dict) else None
            if cmd_type in FAST_CONTROL_COMMANDS:
                dispatch(raw_msg)
            else:
                request_executor.submit(dispatch, raw_msg)
    finally:
        request_executor.shutdown(wait=False, cancel_futures=True)
        manager.shutdown()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
