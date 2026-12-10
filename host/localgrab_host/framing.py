"""Chrome Native Messaging 4-byte length-prefixed UTF-8 JSON framing."""

from __future__ import annotations

import json
import struct
import threading
from typing import Any, BinaryIO, Optional

from .constants import MAX_INBOUND_BYTES, MAX_OUTBOUND_BYTES


class FramingError(Exception):
    """Raised when a native messaging frame is malformed or exceeds size limits."""


_write_lock = threading.Lock()


def read_message(stream: BinaryIO, max_bytes: int = MAX_INBOUND_BYTES) -> Optional[dict[str, Any]]:
    """
    Read a single length-prefixed UTF-8 JSON message from a binary stream.
    Returns None on clean EOF.
    """
    header = stream.read(4)
    if not header:
        return None
    if len(header) < 4:
        raise FramingError("Incomplete 4-byte message length header.")

    (length,) = struct.unpack("=I", header)
    if length == 0:
        raise FramingError("Empty native message frame (length 0).")
    if length > max_bytes:
        raise FramingError(f"Inbound message size {length} exceeds limit of {max_bytes} bytes.")

    payload = bytearray()
    while len(payload) < length:
        chunk = stream.read(length - len(payload))
        if not chunk:
            raise FramingError("Unexpected EOF while reading message payload.")
        payload.extend(chunk)

    try:
        decoded = json.loads(bytes(payload).decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise FramingError(f"Invalid UTF-8 JSON payload: {exc}") from exc

    if not isinstance(decoded, dict):
        raise FramingError("Native message payload must be a JSON object.")
    return decoded


def write_message(
    stream: BinaryIO,
    message: dict[str, Any],
    max_bytes: int = MAX_OUTBOUND_BYTES,
) -> int:
    """
    Encode and write a length-prefixed UTF-8 JSON message to a binary stream.
    Thread-safe. Returns total payload byte length written.
    """
    encoded = json.dumps(message, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    length = len(encoded)
    if length > max_bytes:
        raise FramingError(
            f"Outbound message size {length} exceeds safe limit of {max_bytes} bytes."
        )

    header = struct.pack("=I", length)
    with _write_lock:
        stream.write(header)
        stream.write(encoded)
        stream.flush()
    return length

