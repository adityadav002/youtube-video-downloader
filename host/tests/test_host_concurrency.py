"""Tests for concurrent request dispatch in host.main() and account cookie storage."""

import io
import threading
import time
from pathlib import Path
from unittest.mock import patch

from localgrab_host import host as host_mod
from localgrab_host.framing import read_message, write_message


def test_cancel_and_ping_respond_immediately_during_update_ytdlp(tmp_path: Path):
    update_started = threading.Event()
    release_update = threading.Event()

    def slow_update():
        update_started.set()
        release_update.wait(timeout=5)
        return {"updated": True}

    stdin_buf = io.BytesIO()
    write_message(stdin_buf, {"version": 1, "id": "upd-1", "type": "update_ytdlp", "payload": {}})
    write_message(stdin_buf, {"version": 1, "id": "ping-1", "type": "ping", "payload": {}})
    stdin_buf.seek(0)

    stdout_buf = io.BytesIO()

    class FakeStdin:
        def __init__(self, data: bytes) -> None:
            self._pos = 0
            self._data = data

        def read(self, n: int = -1) -> bytes:
            if self._pos == 0 and n == 4:
                pass
            if self._pos >= len(self._data):
                return b""
            # Wait for update_ytdlp to start before delivering the ping message
            if self._pos > 0:
                update_started.wait(timeout=2)
            chunk = self._data[self._pos : self._pos + n]
            self._pos += len(chunk)
            return chunk

    class FakeStdout:
        def __init__(self) -> None:
            self.messages = []
            self.ping_seen = threading.Event()
            self._buf = bytearray()

        def write(self, b: bytes) -> int:
            self._buf.extend(b)
            while len(self._buf) >= 4:
                import struct
                length = struct.unpack("=I", self._buf[:4])[0]
                if len(self._buf) < 4 + length:
                    break
                payload = bytes(self._buf[4 : 4 + length])
                del self._buf[: 4 + length]
                import json
                msg = json.loads(payload.decode("utf-8"))
                self.messages.append(msg)
                if msg.get("id") == "ping-1":
                    self.ping_seen.set()
                    release_update.set()
            return len(b)

        def flush(self) -> None:
            pass

    fake_in = FakeStdin(stdin_buf.getvalue())
    fake_out = FakeStdout()

    class FakeStream:
        def __init__(self, buf):
            self.buffer = buf

        def write(self, s):
            return len(s)

        def flush(self):
            pass

    with (
        patch.object(host_mod.sys, "stdin", FakeStream(fake_in)),
        patch.object(host_mod.sys, "stdout", FakeStream(fake_out)),
        patch.object(host_mod, "update_ytdlp", side_effect=slow_update),
        patch.object(host_mod, "verify_caller_origin", return_value="chrome-extension://test/"),
        patch.object(host_mod, "VIDORA_DATA_DIR", tmp_path),
    ):
        rc = host_mod.main(["host.py", "chrome-extension://test/"])

    assert rc == 0
    assert fake_out.ping_seen.is_set()
    ids = [m.get("id") for m in fake_out.messages]
    assert ids.index("ping-1") < ids.index("upd-1")


def test_account_cookie_save_and_disconnect(tmp_path: Path):
    ck_path = tmp_path / "cookies.txt"
    res = host_mod.save_account_cookies("# Netscape HTTP Cookie File\n", cookie_path=ck_path)
    assert res["connected"] is True
    assert ck_path.exists()

    res2 = host_mod.disconnect_account(cookie_path=ck_path)
    assert res2["connected"] is False
    assert not ck_path.exists()


def test_frozen_update_ytdlp_installs_into_override_dir(tmp_path: Path):
    import hashlib
    import io as _io
    import json as _json
    import zipfile
    from localgrab_host import doctor as doctor_mod

    wheel_buf = _io.BytesIO()
    with zipfile.ZipFile(wheel_buf, "w") as zf:
        zf.writestr("yt_dlp/__init__.py", "__version__ = '2099.01.01'\n")
        zf.writestr("yt_dlp/version.py", "__version__ = '2099.01.01'\n")
    wheel_bytes = wheel_buf.getvalue()
    wheel_sha = hashlib.sha256(wheel_bytes).hexdigest()

    pypi_meta = _json.dumps({
        "info": {"version": "2099.01.01"},
        "urls": [{
            "packagetype": "bdist_wheel",
            "filename": "yt_dlp-2099.01.01-py3-none-any.whl",
            "url": "https://files.pythonhosted.org/fake.whl",
            "digests": {"sha256": wheel_sha},
        }],
    }).encode("utf-8")

    class FakeResp:
        def __init__(self, data: bytes) -> None:
            self._data = data

        def read(self) -> bytes:
            return self._data

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

    def fake_urlopen(req, timeout=30, context=None):
        url = req.full_url if hasattr(req, "full_url") else str(req)
        if "pypi.org" in url:
            return FakeResp(pypi_meta)
        return FakeResp(wheel_bytes)

    override_dir = tmp_path / "yt_dlp_override"
    with (
        patch.object(doctor_mod.sys, "frozen", True, create=True),
        patch.object(doctor_mod, "YTDLP_OVERRIDE_DIR", override_dir),
        patch.object(doctor_mod.urllib.request, "urlopen", side_effect=fake_urlopen),
    ):
        res = doctor_mod.update_ytdlp()

    assert res["updated"] is True
    assert (override_dir / "yt_dlp" / "version.py").exists()

