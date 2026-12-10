"""Main entry point for the LocalGrab Chrome Native Messaging Host."""

from __future__ import annotations

import json
import logging
import sys
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any, Dict, Iterable, Optional

from .constants import DEFAULT_ALLOWED_ORIGINS, HOST_VERSION, PROTOCOL_VERSION
from .doctor import open_folder, run_doctor, update_ytdlp
from .downloader import DownloadManager
from .errors import LocalGrabError
from .framing import FramingError, read_message, write_message
from .protocol import make_error, make_event, make_response, validate_request
from .security import verify_caller_origin


def setup_logging() -> logging.Logger:
    """Configure logging strictly to file and stderr (never stdout)."""
    log_dir = Path.home() / ".localgrab" / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    log_file = log_dir / "host.log"

    root = logging.getLogger("localgrab")
    root.setLevel(logging.INFO)
    if not root.handlers:
        fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s")
        file_handler = RotatingFileHandler(log_file, maxBytes=2 * 1024 * 1024, backupCount=3, encoding="utf-8")
        file_handler.setFormatter(fmt)
        stderr_handler = logging.StreamHandler(sys.stderr)
        stderr_handler.setFormatter(fmt)
        root.addHandler(file_handler)
        root.addHandler(stderr_handler)
    return root


def load_allowed_origins() -> Iterable[str]:
    """Load allowed_origins from adjacent com.localgrab.host.json if present, else defaults."""
    manifest_path = Path(__file__).resolve().parent.parent / "com.localgrab.host.json"
    if manifest_path.exists():
        try:
            data = json.loads(manifest_path.read_text(encoding="utf-8"))
            origins = data.get("allowed_origins")
            if isinstance(origins, list) and origins:
                return [str(o) for o in origins]
        except Exception:
            pass
    return DEFAULT_ALLOWED_ORIGINS


def handle_message(
    raw_msg: Any,
    manager: DownloadManager,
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
            return make_response(req_id, manager.get_info(p["url"], cookies_from_browser=p.get("cookies_from_browser")))
        if req.cmd_type == "list_formats":
            return make_response(req_id, manager.list_formats(p["url"], cookies_from_browser=p.get("cookies_from_browser")))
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

        raise LocalGrabError("UNKNOWN_COMMAND", f"Unhandled command: {req.cmd_type}")

    except LocalGrabError as err:
        return make_error(req_id, err.code, err.message)
    except Exception as exc:
        logging.getLogger("localgrab.host").exception("Unhandled host error")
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
        log.info("LocalGrab host started for origin: %s", origin)
    except PermissionError as exc:
        log.error("Origin verification failed: %s", exc)
        return 1

    def emit_event(event_name: str, data: Dict[str, Any]) -> None:
        try:
            write_message(binary_stdout, make_event(event_name, data))
        except Exception as exc:
            log.warning("Failed writing event %s: %s", event_name, exc)

    manager = DownloadManager(emit_event=emit_event)

    try:
        while True:
            try:
                raw_msg = read_message(binary_stdin)
            except FramingError as fe:
                log.error("Framing error: %s", fe)
                write_message(binary_stdout, make_error(None, "INVALID_REQUEST", str(fe)))
                break

            if raw_msg is None:
                log.info("EOF received on stdin; shutting down cleanly.")
                break

            response = handle_message(raw_msg, manager)
            write_message(binary_stdout, response)
    finally:
        manager.shutdown()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

