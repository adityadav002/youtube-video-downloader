"""yt-dlp download manager: TTL info cache, client/cookie fallback, queue, concurrency, temp dirs."""

from __future__ import annotations

import logging
import os
import shutil
import tempfile
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from yt_dlp import YoutubeDL

from .constants import ACCOUNT_COOKIE_FILE, INFO_CACHE_TTL_SEC, PROGRESS_INTERVAL_SEC
from .doctor import detect_js_runtimes, detect_po_token_provider
from .errors import DownloadCancelled, LocalGrabError, classify_ytdlp_error
from .security import (
    resolve_download_dir,
    resolve_safe_path,
    sanitize_filename_template,
    validate_youtube_url,
)

logger = logging.getLogger("vidora.downloader")


def _http_retry_sleep(n: int = 0, **_kwargs: Any) -> float:
    return float(min(8, 2 ** n))


class _YtdlpLogger:
    """Routes yt-dlp internal messages to Python logging (never stdout)."""

    def debug(self, msg: str) -> None:
        if msg.startswith("[debug] "):
            logger.debug(msg)
        else:
            logger.info(msg)

    def info(self, msg: str) -> None:
        logger.info(msg)

    def warning(self, msg: str) -> None:
        logger.warning(msg)

    def error(self, msg: str) -> None:
        logger.error(msg)


@dataclass
class DownloadJob:
    job_id: str
    video_id: str
    url: str
    title: str
    format_preset: str
    resolution: Optional[int]
    download_dir: Path
    status: str = "queued"  # queued | downloading | merging | complete | cancelled | failed
    progress_percent: float = 0.0
    speed_bytes_per_sec: Optional[float] = None
    eta_seconds: Optional[int] = None
    downloaded_bytes: int = 0
    total_bytes: int = 0
    file_path: Optional[str] = None
    file_size_bytes: Optional[int] = None
    error_code: Optional[str] = None
    error_message: Optional[str] = None
    warning: Optional[str] = None
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    cancel_event: threading.Event = field(default_factory=threading.Event, repr=False)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "job_id": self.job_id,
            "video_id": self.video_id,
            "url": self.url,
            "title": self.title,
            "format_preset": self.format_preset,
            "resolution": self.resolution,
            "download_dir": str(self.download_dir),
            "status": self.status,
            "progress_percent": round(self.progress_percent, 1),
            "speed_bytes_per_sec": self.speed_bytes_per_sec,
            "eta_seconds": self.eta_seconds,
            "downloaded_bytes": self.downloaded_bytes,
            "total_bytes": self.total_bytes,
            "file_path": self.file_path,
            "file_size_bytes": self.file_size_bytes,
            "error_code": self.error_code,
            "error_message": self.error_message,
            "warning": self.warning,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class DownloadManager:
    """Manages cached metadata inspection and concurrent yt-dlp downloads."""

    def __init__(
        self,
        emit_event: Optional[Callable[[str, Dict[str, Any]], None]] = None,
        max_workers: int = 4,
        info_cache_ttl: float = INFO_CACHE_TTL_SEC,
        cookie_file_path: Path = ACCOUNT_COOKIE_FILE,
    ) -> None:
        self._emit_event = emit_event or (lambda _name, _data: None)
        self._executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="vidora-dl")
        self._lock = threading.Lock()
        self._jobs: Dict[str, DownloadJob] = {}
        self._concurrency_limit = 2
        self._active_count = 0
        self._slot_cond = threading.Condition(self._lock)
        self._info_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self._info_cache_ttl = info_cache_ttl
        self._cookie_file_path = cookie_file_path

    def shutdown(self) -> None:
        with self._lock:
            for job in self._jobs.values():
                if job.status in ("queued", "downloading", "merging"):
                    job.cancel_event.set()
        self._executor.shutdown(wait=False, cancel_futures=True)

    def _get_cached_raw_info(self, video_id: str) -> Optional[Dict[str, Any]]:
        now = time.monotonic()
        with self._lock:
            entry = self._info_cache.get(video_id)
            if not entry:
                return None
            expires_at, info = entry
            if now >= expires_at:
                del self._info_cache[video_id]
                return None
            return info

    def _set_cached_raw_info(self, video_id: str, info: Dict[str, Any]) -> None:
        with self._lock:
            self._info_cache[video_id] = (time.monotonic() + self._info_cache_ttl, info)

    def _base_ydl_opts(
        self,
        cookies_from_browser: Optional[str] = None,
        cookiefile: Optional[str] = None,
        player_clients: Optional[List[str]] = None,
        include_po_token: bool = False,
    ) -> Dict[str, Any]:
        opts: Dict[str, Any] = {
            "quiet": True,
            "no_warnings": True,
            "noprogress": True,
            "noplaylist": True,
            "color": "no_color",
            "sleep_interval_requests": 0.75,
            "retries": 3,
            "fragment_retries": 3,
            "extractor_retries": 2,
            "retry_sleep_functions": {"http": _http_retry_sleep},
            "logger": _YtdlpLogger(),
        }

        runtimes = detect_js_runtimes()
        if runtimes:
            opts["js_runtimes"] = {rt: {} for rt in runtimes}

        if include_po_token:
            po_info = detect_po_token_provider()
            if po_info.get("reachable"):
                opts.setdefault("extractor_args", {})
                opts["extractor_args"]["youtubepot-bgutilhttp"] = {
                    "base_url": [po_info["url"]]
                }

        if player_clients:
            opts.setdefault("extractor_args", {})
            opts["extractor_args"].setdefault("youtube", {})
            opts["extractor_args"]["youtube"]["player_client"] = player_clients

        if cookiefile:
            opts["cookiefile"] = cookiefile
        elif cookies_from_browser:
            opts["cookiesfrombrowser"] = (cookies_from_browser,)

        return opts

    def _prepare_temp_cookie_copy(self) -> Optional[str]:
        """Copy stored account cookies to a temp file because yt-dlp rewrites cookiefile on exit."""
        if not self._cookie_file_path.exists():
            return None
        fd, tmp_path = tempfile.mkstemp(prefix="vidora_ck_", suffix=".txt")
        os.close(fd)
        shutil.copy2(self._cookie_file_path, tmp_path)
        try:
            os.chmod(tmp_path, 0o600)
        except OSError:
            pass
        return tmp_path

    def _run_ydl_with_strategy(
        self,
        url: str,
        *,
        download: bool,
        extra_opts: Optional[Dict[str, Any]] = None,
        cookies_from_browser: Optional[str] = None,
        use_account_cookies: bool = False,
        on_prepared: Optional[Callable[[YoutubeDL, Dict[str, Any]], None]] = None,
    ) -> Tuple[Dict[str, Any], Optional[str]]:
        """
        Execute yt-dlp extract_info using default clients first.
        - On COOKIE_READ_ERROR: retry once without cookies and report which path succeeded.
        - On BOT_CHECK: retry once with mweb client (+ PO token if reachable).
        """
        notice: Optional[str] = None
        temp_cookie_paths: List[str] = []

        def run_attempt(
            browser_ck: Optional[str],
            acct_ck: bool,
            clients: Optional[List[str]],
            po_token: bool,
        ) -> Dict[str, Any]:
            ck_file: Optional[str] = None
            if acct_ck:
                ck_file = self._prepare_temp_cookie_copy()
                if ck_file:
                    temp_cookie_paths.append(ck_file)

            opts = self._base_ydl_opts(
                cookies_from_browser=browser_ck,
                cookiefile=ck_file,
                player_clients=clients,
                include_po_token=po_token,
            )
            if extra_opts:
                opts.update(extra_opts)

            with YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=download)
                if on_prepared is not None and info is not None:
                    on_prepared(ydl, info)
                return info

        try:
            try:
                info = run_attempt(cookies_from_browser, use_account_cookies, None, False)
                return info, notice
            except Exception as exc:
                err = classify_ytdlp_error(exc)

                if err.code == "COOKIE_READ_ERROR" and (cookies_from_browser or use_account_cookies):
                    logger.warning("Cookie read failed (%s); retrying without cookies.", err.code)
                    notice = "Browser cookies could not be read; completed without cookies."
                    try:
                        info = run_attempt(None, False, None, False)
                        return info, notice
                    except Exception as retry_exc:
                        err = classify_ytdlp_error(retry_exc)
                        if err.code != "BOT_CHECK":
                            raise err from retry_exc

                if err.code == "BOT_CHECK":
                    logger.info("Bot check encountered; retrying once with mweb client.")
                    try:
                        info = run_attempt(None, False, ["mweb"], True)
                        notice = "Retried using mweb client after YouTube bot verification."
                        return info, notice
                    except Exception as mweb_exc:
                        raise classify_ytdlp_error(mweb_exc) from mweb_exc

                raise err from exc
        finally:
            for p in temp_cookie_paths:
                try:
                    Path(p).unlink(missing_ok=True)
                except OSError:
                    pass

    @staticmethod
    def _format_video_info(info: Dict[str, Any], cached: bool = False, notice: Optional[str] = None) -> Dict[str, Any]:
        is_live = bool(info.get("is_live"))
        formats = info.get("formats") or []
        heights = sorted(
            {
                int(f["height"])
                for f in formats
                if isinstance(f, dict) and f.get("height") and f.get("vcodec") not in (None, "none")
            },
            reverse=True,
        )
        result: Dict[str, Any] = {
            "video_id": info.get("id"),
            "canonical_url": f"https://www.youtube.com/watch?v={info.get('id')}",
            "title": info.get("title") or "Untitled Video",
            "channel": info.get("channel") or info.get("uploader") or "Unknown Channel",
            "channel_id": info.get("channel_id"),
            "duration": info.get("duration"),
            "thumbnail": info.get("thumbnail"),
            "is_live": is_live,
            "license": info.get("license"),
            "resolutions": [h for h in heights if h in (2160, 1440, 1080, 720, 480, 360)][:8],
            "cached": cached,
        }
        if notice:
            result["notice"] = notice
        return result

    def get_info(
        self,
        url: str,
        cookies_from_browser: Optional[str] = None,
        use_account_cookies: bool = False,
    ) -> Dict[str, Any]:
        video_id, canonical_url = validate_youtube_url(url)
        cached = self._get_cached_raw_info(video_id)
        if cached is not None:
            return self._format_video_info(cached, cached=True)

        info, notice = self._run_ydl_with_strategy(
            canonical_url,
            download=False,
            cookies_from_browser=cookies_from_browser,
            use_account_cookies=use_account_cookies,
        )
        if not info:
            raise LocalGrabError("VIDEO_UNAVAILABLE", "Could not extract video information.")

        self._set_cached_raw_info(video_id, info)
        return self._format_video_info(info, cached=False, notice=notice)

    def list_formats(
        self,
        url: str,
        cookies_from_browser: Optional[str] = None,
        use_account_cookies: bool = False,
    ) -> Dict[str, Any]:
        info = self.get_info(
            url,
            cookies_from_browser=cookies_from_browser,
            use_account_cookies=use_account_cookies,
        )
        ffmpeg_ok = shutil.which("ffmpeg") is not None
        presets = [
            {
                "id": "best_mp4",
                "label": "Best Quality (MP4)" if ffmpeg_ok else "Best Progressive (No FFmpeg)",
                "requires_ffmpeg": False,
            },
            {
                "id": "video_resolution",
                "label": "Specific Resolution (MP4)",
                "requires_ffmpeg": False,
            },
            {
                "id": "audio_m4a",
                "label": "Audio Only (M4A)",
                "requires_ffmpeg": True,
            },
            {
                "id": "audio_mp3",
                "label": "Audio Only (MP3)",
                "requires_ffmpeg": True,
            },
        ]
        return {
            "video_id": info["video_id"],
            "is_live": info["is_live"],
            "ffmpeg_available": ffmpeg_ok,
            "presets": presets,
            "resolutions": info["resolutions"],
        }

    def start_download(self, params: Dict[str, Any]) -> Dict[str, Any]:
        job_id = params.get("job_id") or str(uuid.uuid4())
        download_dir = resolve_download_dir(params.get("download_dir"))

        with self._slot_cond:
            self._concurrency_limit = int(params.get("concurrency", 2))
            self._slot_cond.notify_all()

        job = DownloadJob(
            job_id=job_id,
            video_id=params["video_id"],
            url=params["url"],
            title=params.get("title") or params["video_id"],
            format_preset=params["format_preset"],
            resolution=params.get("resolution"),
            download_dir=download_dir,
        )

        with self._lock:
            self._jobs[job_id] = job

        self._executor.submit(self._run_job, job, params)
        return job.to_dict()

    def cancel(self, job_id: str) -> Dict[str, Any]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                raise LocalGrabError("INVALID_REQUEST", f"Job '{job_id}' not found.")
            job.cancel_event.set()
            if job.status == "queued":
                job.status = "cancelled"
                job.updated_at = time.time()
                snapshot = job.to_dict()
            else:
                snapshot = job.to_dict()

        if snapshot["status"] == "cancelled":
            self._emit_event("download_cancelled", snapshot)
        return {"job_id": job_id, "status": "cancelled"}

    def get_status(self, job_id: Optional[str] = None) -> Dict[str, Any]:
        with self._lock:
            if job_id:
                job = self._jobs.get(job_id)
                if not job:
                    raise LocalGrabError("INVALID_REQUEST", f"Job '{job_id}' not found.")
                return {"jobs": [job.to_dict()]}
            jobs = sorted(self._jobs.values(), key=lambda j: j.created_at, reverse=True)
            return {"jobs": [j.to_dict() for j in jobs]}

    def _acquire_slot(self, job: DownloadJob) -> bool:
        with self._slot_cond:
            while self._active_count >= self._concurrency_limit:
                if job.cancel_event.is_set():
                    return False
                self._slot_cond.wait(timeout=0.5)
            if job.cancel_event.is_set():
                return False
            self._active_count += 1
            return True

    def _release_slot(self) -> None:
        with self._slot_cond:
            self._active_count = max(0, self._active_count - 1)
            self._slot_cond.notify_all()

    def _run_job(self, job: DownloadJob, params: Dict[str, Any]) -> None:
        if not self._acquire_slot(job):
            with self._lock:
                job.status = "cancelled"
                job.updated_at = time.time()
                snap = job.to_dict()
            self._emit_event("download_cancelled", snap)
            return

        job_temp_dir = Path(tempfile.mkdtemp(prefix=f"vidora_{job.job_id}_"))
        try:
            ffmpeg_ok = shutil.which("ffmpeg") is not None
            preset = params["format_preset"]

            if preset in ("audio_m4a", "audio_mp3") and not ffmpeg_ok:
                raise LocalGrabError(
                    "FFMPEG_MISSING",
                    "FFmpeg is required for audio extraction (M4A/MP3). Install FFmpeg and check Doctor.",
                )

            # Reuse cached extract_info result when available (avoids redundant extract_info call)
            cached_info = self._get_cached_raw_info(job.video_id)
            if cached_info is not None:
                if cached_info.get("is_live"):
                    raise LocalGrabError("LIVE_STREAM_UNSUPPORTED", "Live streams cannot be downloaded.")
                with self._lock:
                    job.title = cached_info.get("title") or job.title

            with self._lock:
                job.status = "downloading"
                job.updated_at = time.time()
                self._emit_event("download_progress", job.to_dict())

            template = sanitize_filename_template(params.get("filename_template"))
            extra_opts: Dict[str, Any] = {
                "continuedl": True,
                "nopart": False,
                "windowsfilenames": True,
                "restrictfilenames": False,
                "paths": {
                    "home": str(job.download_dir),
                    "temp": str(job_temp_dir),
                },
                "outtmpl": f"{template}.%(ext)s",
            }

            if params.get("rate_limit"):
                extra_opts["ratelimit"] = params["rate_limit"]

            if preset == "best_mp4":
                if ffmpeg_ok:
                    extra_opts["format"] = "bestvideo+bestaudio/best"
                    extra_opts["merge_output_format"] = "mp4"
                else:
                    extra_opts["format"] = "best[ext=mp4]/best"
                    job.warning = "FFmpeg not found; downloaded single progressive stream instead of merging best video+audio."
            elif preset == "video_resolution":
                h = int(params["resolution"])
                if ffmpeg_ok:
                    extra_opts["format"] = f"bestvideo[height<={h}]+bestaudio/best[height<={h}]/best"
                    extra_opts["merge_output_format"] = "mp4"
                else:
                    extra_opts["format"] = f"best[height<={h}][ext=mp4]/best[height<={h}]/best"
                    job.warning = "FFmpeg not found; downloaded single progressive stream."
            elif preset == "audio_m4a":
                extra_opts["format"] = "bestaudio/best"
                extra_opts["postprocessors"] = [{
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "m4a",
                    "preferredquality": "192",
                }]
            elif preset == "audio_mp3":
                extra_opts["format"] = "bestaudio/best"
                extra_opts["postprocessors"] = [{
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "mp3",
                    "preferredquality": "192",
                }]

            if params.get("download_subtitles"):
                extra_opts["writesubtitles"] = True
                extra_opts["writeautomaticsub"] = True
                extra_opts["subtitleslangs"] = [params.get("subtitle_lang", "en")]

            if params.get("download_thumbnail"):
                extra_opts["writethumbnail"] = True

            def refuse_live_filter(info_dict: Dict[str, Any], *, incomplete: bool = False) -> Optional[str]:
                if info_dict.get("is_live"):
                    raise LocalGrabError("LIVE_STREAM_UNSUPPORTED", "Live streams cannot be downloaded.")
                return None

            extra_opts["match_filter"] = refuse_live_filter

            last_emit = [0.0]

            def progress_hook(d: Dict[str, Any]) -> None:
                if job.cancel_event.is_set():
                    raise DownloadCancelled()

                status = d.get("status")
                if status == "downloading":
                    total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
                    downloaded = d.get("downloaded_bytes") or 0
                    pct = (downloaded * 100.0 / total) if total > 0 else 0.0
                    now = time.monotonic()
                    if now - last_emit[0] >= PROGRESS_INTERVAL_SEC or pct >= 100.0:
                        last_emit[0] = now
                        with self._lock:
                            job.status = "downloading"
                            job.progress_percent = min(100.0, pct)
                            job.downloaded_bytes = int(downloaded)
                            job.total_bytes = int(total)
                            job.speed_bytes_per_sec = d.get("speed")
                            job.eta_seconds = d.get("eta")
                            job.updated_at = time.time()
                            snap = job.to_dict()
                        self._emit_event("download_progress", snap)
                elif status == "finished":
                    with self._lock:
                        job.status = "merging"
                        job.progress_percent = 100.0
                        job.updated_at = time.time()
                        snap = job.to_dict()
                    self._emit_event("download_progress", snap)

            extra_opts["progress_hooks"] = [progress_hook]

            if job.cancel_event.is_set():
                raise DownloadCancelled()

            prepared_holder: List[str] = []

            def on_prepared(ydl: YoutubeDL, info_dl: Dict[str, Any]) -> None:
                if info_dl.get("is_live"):
                    raise LocalGrabError("LIVE_STREAM_UNSUPPORTED", "Live streams cannot be downloaded.")
                self._set_cached_raw_info(job.video_id, info_dl)
                with self._lock:
                    job.title = info_dl.get("title") or job.title
                prepared_holder.append(ydl.prepare_filename(info_dl))

            info_dl, strategy_notice = self._run_ydl_with_strategy(
                job.url,
                download=True,
                extra_opts=extra_opts,
                cookies_from_browser=params.get("cookies_from_browser"),
                use_account_cookies=bool(params.get("use_account_cookies")),
                on_prepared=on_prepared,
            )

            if strategy_notice and not job.warning:
                job.warning = strategy_notice

            prepared = prepared_holder[0] if prepared_holder else ""
            final_path = self._resolve_final_output_path(prepared, preset, job.download_dir)
            safe_final = resolve_safe_path(job.download_dir, final_path).resolve()
            size_bytes = safe_final.stat().st_size if safe_final.exists() else None

            with self._lock:
                job.status = "complete"
                job.progress_percent = 100.0
                job.file_path = str(safe_final)
                job.file_size_bytes = size_bytes
                job.speed_bytes_per_sec = None
                job.eta_seconds = 0
                job.updated_at = time.time()
                snap = job.to_dict()

            self._emit_event("download_complete", snap)

        except DownloadCancelled:
            shutil.rmtree(job_temp_dir, ignore_errors=True)
            self._cleanup_partial_files(job.download_dir, job.video_id)
            with self._lock:
                job.status = "cancelled"
                job.updated_at = time.time()
                snap = job.to_dict()
            self._emit_event("download_cancelled", snap)

        except Exception as exc:
            shutil.rmtree(job_temp_dir, ignore_errors=True)
            self._cleanup_partial_files(job.download_dir, job.video_id)
            err = classify_ytdlp_error(exc)
            logger.exception("Download job %s failed: %s", job.job_id, err.message)
            with self._lock:
                job.status = "failed"
                job.error_code = err.code
                job.error_message = err.message
                job.updated_at = time.time()
                snap = job.to_dict()
            self._emit_event("download_error", snap)

        finally:
            shutil.rmtree(job_temp_dir, ignore_errors=True)
            self._release_slot()

    @staticmethod
    def _resolve_final_output_path(prepared: str, preset: str, download_dir: Path) -> Path:
        if not prepared:
            return download_dir
        candidate = Path(prepared)
        if not candidate.is_absolute():
            candidate = download_dir / candidate
        if candidate.exists():
            return candidate
        stem = candidate.with_suffix("")
        ext_order = {
            "audio_m4a": ["m4a", "mp4", "webm"],
            "audio_mp3": ["mp3", "m4a", "webm"],
        }.get(preset, ["mp4", "mkv", "webm", "mov"])
        for ext in ext_order:
            test_path = Path(f"{stem}.{ext}")
            if test_path.exists():
                return test_path
        return candidate

    @staticmethod
    def _cleanup_partial_files(download_dir: Path, video_id: str) -> None:
        try:
            for item in os.listdir(download_dir):
                if video_id in item and item.endswith(".part"):
                    target = download_dir / item
                    if target.is_file():
                        target.unlink(missing_ok=True)
        except Exception as exc:
            logger.warning("Cleanup warning: %s", exc)
