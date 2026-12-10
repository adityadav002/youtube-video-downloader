"""Tests for Chrome Native Messaging 4-byte framing."""

import io
import json
import struct
import pytest

from localgrab_host.framing import FramingError, read_message, write_message


def test_roundtrip_framing():
    buf = io.BytesIO()
    msg = {"version": 1, "id": "abc", "type": "ping", "payload": {"emoji": "🎬"}}
    written = write_message(buf, msg)
    assert written > 0

    buf.seek(0)
    decoded = read_message(buf)
    assert decoded == msg


def test_eof_returns_none():
    buf = io.BytesIO(b"")
    assert read_message(buf) is None


def test_incomplete_header_raises():
    buf = io.BytesIO(b"\x01\x00")
    with pytest.raises(FramingError):
        read_message(buf)


def test_oversized_outbound_message_rejected():
    buf = io.BytesIO()
    huge = {"data": "x" * 1000}
    with pytest.raises(FramingError):
        write_message(buf, huge, max_bytes=100)


def test_oversized_inbound_message_rejected():
    header = struct.pack("=I", 2048)
    buf = io.BytesIO(header + b"{}" * 1024)
    with pytest.raises(FramingError):
        read_message(buf, max_bytes=512)


def test_non_object_json_rejected():
    raw = json.dumps([1, 2, 3]).encode("utf-8")
    buf = io.BytesIO(struct.pack("=I", len(raw)) + raw)
    with pytest.raises(FramingError):
        read_message(buf)

