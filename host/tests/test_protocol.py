"""Tests for versioned protocol validation."""

import pytest

from localgrab_host.errors import LocalGrabError
from localgrab_host.protocol import validate_request


def test_valid_ping_request():
    req = validate_request({"version": 1, "id": "1", "type": "ping"})
    assert req.cmd_type == "ping"
    assert req.payload == {}


def test_unsupported_version():
    with pytest.raises(LocalGrabError) as exc:
        validate_request({"version": 99, "id": "1", "type": "ping"})
    assert exc.value.code == "UNSUPPORTED_VERSION"


def test_unknown_command():
    with pytest.raises(LocalGrabError) as exc:
        validate_request({"version": 1, "id": "1", "type": "drop_db"})
    assert exc.value.code == "UNKNOWN_COMMAND"


def test_start_download_validates_preset_and_resolution():
    req = validate_request({
        "version": 1,
        "id": "dl-1",
        "type": "start_download",
        "payload": {
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "format_preset": "video_resolution",
            "resolution": 720,
            "rate_limit": "2M",
            "concurrency": 3,
        },
    })
    assert req.payload["video_id"] == "dQw4w9WgXcQ"
    assert req.payload["resolution"] == 720
    assert req.payload["rate_limit"] == 2 * 1024 * 1024
    assert req.payload["concurrency"] == 3


def test_start_download_rejects_invalid_resolution():
    with pytest.raises(LocalGrabError) as exc:
        validate_request({
            "version": 1,
            "id": "dl-2",
            "type": "start_download",
            "payload": {
                "url": "https://youtu.be/dQw4w9WgXcQ",
                "format_preset": "video_resolution",
                "resolution": 999,
            },
        })
    assert exc.value.code == "INVALID_REQUEST"


def test_start_download_rejects_bad_concurrency():
    with pytest.raises(LocalGrabError) as exc:
        validate_request({
            "version": 1,
            "id": "dl-3",
            "type": "start_download",
            "payload": {
                "url": "https://youtu.be/dQw4w9WgXcQ",
                "format_preset": "best_mp4",
                "concurrency": 10,
            },
        })
    assert exc.value.code == "INVALID_REQUEST"

