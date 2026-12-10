"""Tests for URL validation, filename sanitization, path confinement, and origin verification."""

from pathlib import Path
import pytest

from localgrab_host.errors import LocalGrabError
from localgrab_host.security import (
    parse_rate_limit,
    resolve_safe_path,
    sanitize_filename,
    sanitize_filename_template,
    validate_youtube_url,
    verify_caller_origin,
)


@pytest.mark.parametrize(
    "url,expected_id",
    [
        ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s", "dQw4w9WgXcQ"),
        ("https://m.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://youtu.be/dQw4w9WgXcQ?si=abc", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/shorts/fLxK5itd6VY", "fLxK5itd6VY"),
    ],
)
def test_valid_youtube_urls(url, expected_id):
    vid, canonical = validate_youtube_url(url)
    assert vid == expected_id
    assert canonical == f"https://www.youtube.com/watch?v={expected_id}"


@pytest.mark.parametrize(
    "bad_url",
    [
        "",
        "http://www.youtube.com/watch?v=dQw4w9WgXcQ",  # non-https rejected
        "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
        "https://evil.com/?q=youtube.com/watch?v=dQw4w9WgXcQ",
        "https://www.youtube.com/playlist?list=PL123456",
        "https://www.youtube.com/@somechannel",
        "file:///etc/passwd",
        "https://169.254.169.254/latest/meta-data",
    ],
)
def test_invalid_youtube_urls_rejected(bad_url):
    with pytest.raises(LocalGrabError) as exc:
        validate_youtube_url(bad_url)
    assert exc.value.code == "INVALID_URL"


def test_sanitize_filename():
    assert sanitize_filename('My: "Cool" / Video? * <1>') == "My_ _Cool_ _ Video_ _ _1_"
    assert sanitize_filename("CON") == "_CON"
    assert sanitize_filename("   ...   ") == "video"


def test_sanitize_filename_template_blocks_traversal():
    tpl = sanitize_filename_template("../../etc/%(title)s")
    assert ".." not in tpl
    assert "/" not in tpl
    assert "\\" not in tpl


def test_resolve_safe_path_confines_to_base(tmp_path: Path):
    base = tmp_path / "downloads"
    base.mkdir()
    ok = resolve_safe_path(base, "video.mp4")
    assert ok == (base / "video.mp4").resolve()

    with pytest.raises(LocalGrabError) as exc:
        resolve_safe_path(base, "../outside.mp4")
    assert exc.value.code == "PATH_SECURITY_ERROR"


def test_verify_caller_origin():
    allowed = ["chrome-extension://bcdcjdlfghpoklnkhimikdijbpbokleo/"]
    assert (
        verify_caller_origin(
            ["host.py", "chrome-extension://bcdcjdlfghpoklnkhimikdijbpbokleo/", "--parent-window=0"],
            allowed,
        )
        == "chrome-extension://bcdcjdlfghpoklnkhimikdijbpbokleo/"
    )

    with pytest.raises(PermissionError):
        verify_caller_origin(["host.py", "chrome-extension://evilid/"], allowed)

    with pytest.raises(PermissionError):
        verify_caller_origin(["host.py"], allowed)


def test_parse_rate_limit():
    assert parse_rate_limit(None) is None
    assert parse_rate_limit("500K") == 500 * 1024
    assert parse_rate_limit("2M") == 2 * 1024 * 1024
    with pytest.raises(LocalGrabError):
        parse_rate_limit("fast")

