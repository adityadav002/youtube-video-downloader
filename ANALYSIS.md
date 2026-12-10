# Reference Analysis: `Youtube-Analyzer`

> **Purpose:** Phase 1 inspection of `e:\CODE\06_Data_Science\21_Youtube_Video_Analyzer` (reference-only).  
> **Scope:** Documents how `Youtube-Analyzer` implements `yt-dlp` downloads, format selection, FFmpeg merging, PO-token / JS runtime configuration, rate limiting, job handling, and error handling—and separates **server-specific patterns (do not reuse)** from **portable design lessons** for **LocalGrab**.

---

## 1. Repository Overview

`Youtube-Analyzer` is a client-server web application designed for local execution and Render cloud hosting (`render.yaml`):

- **Frontend (`frontend/`):** React 18, Vite 5, Tailwind CSS, TanStack Query, Lucide React (`frontend/src/pages/Downloader.jsx`).
- **Backend (`backend/`):** Flask 3.0.3, Flask-SQLAlchemy 3.1.1, Flask-Migrate/Alembic, Flask-Limiter, Marshmallow, Gunicorn (`render.yaml`).
- **Persistence:** MySQL locally or PostgreSQL on Render (`DATABASE_URL`).
- **Extraction & Media:** `yt-dlp` (`2026.7.4`), `yt-dlp-ejs` (`0.8.0`), `bgutil-ytdlp-pot-provider` (`1.3.1`), and `ffmpeg`.
- **Background Jobs:** Thread-based `task_dispatcher` (`USE_CELERY=false` default) or Celery + Redis (`backend/app/jobs/video_jobs.py`).

---

## 2. How Downloads Are Implemented

`Youtube-Analyzer` has two download paths in `backend/app/controllers/download_controller.py`:

1. **Queued Background Download (`POST /api/downloads` -> `video_jobs.download_video_task`):**
   - Validates `url` via `extract_video_id` (`backend/app/utils/youtube_url.py`).
   - Resolves/imports the video into the `videos` DB table (`resolve_video`).
   - Checks free disk space via `shutil.disk_usage` (requires >= 500 MB free, else HTTP `507`).
   - Checks `DownloadHistory` for duplicate completed or in-progress downloads (`409` or `200`).
   - Creates `DownloadHistory` and `ProcessingQueue` rows, dispatches `download_video_task(job_id, history.id)`.
   - Frontend (`Downloader.jsx`) polls `GET /api/downloads` every `1500ms` while active, then downloads the completed file via `GET /api/downloads/<id>/file` using a hidden `<a>` tag.

2. **Direct Stream Download (`POST /api/downloads/direct`):**
   - Downloads synchronously to `tempfile.gettempdir()` using `SafeYoutubeDL(ydl_opts)`, streams the file back via Flask `send_file(..., as_attachment=True)`, and deletes the temp file in `@response.call_on_close`.

### What is Server-Specific (Do Not Reuse)
- Flask routes, Gunicorn `--timeout 90`, `ENABLE_DOWNLOADS`, `ENABLE_LOCAL_FILE_OPEN` flags.
- SQLAlchemy `Video` / `DownloadHistory` / `ProcessingQueue` database persistence and `resolve_video` DB pre-registration.
- Hidden `<a>` tag HTTP file streaming from server disk to browser (LocalGrab writes directly to the user's configured local folder via the native host).
- YouTube Data API v3 (`YOUTUBE_API_KEY`) for metadata/search; LocalGrab uses `yt-dlp` (`extract_info(..., download=False)`) locally with zero API keys.
- Render `/etc/secrets/cookies.txt` read-only secret mounting and copying to `/tmp/rendered_cookies.txt`.

### Useful Design Lessons
- **Strict URL & Video ID Parsing (`backend/app/utils/youtube_url.py`):** Uses `urllib.parse.urlparse` with an explicit domain allowlist (`youtube.com`, `www.youtube.com`, `m.youtube.com`, `music.youtube.com`, `youtu.be`), strict 11-character regex (`^[A-Za-z0-9_-]{11}$`), and canonical URL reconstruction (`https://www.youtube.com/watch?v={video_id}`). Prevents SSRF and lookalike domains.
- **Format Sanitization:** Explicitly guards against `'undefined'`, `'null'`, `'none'`, `''` coming from frontend state before passing to `yt-dlp`.
- **Actual Output File Resolution:** `ydl.prepare_filename(info_dict)` can return the pre-merge extension (e.g. `.webm`), so after FFmpeg merging it checks `os.path.exists(final_path)` and probes `[final_ext, 'mp4', 'mkv', 'webm', 'mp3', 'm4a', 'wav']` on the same `base_name`.

---

## 3. Format Selection & FFmpeg Merging

Implemented in `backend/app/jobs/video_jobs.py` and `backend/app/controllers/download_controller.py`:

- **FFmpeg Detection:** `ffmpeg_available = shutil.which('ffmpeg') is not None`.
- **Video Mode:**
  - `best` with FFmpeg: `bestvideo+bestaudio/best`; without FFmpeg: `best` (single pre-muxed stream, typically capped at 360p/720p).
  - Specific height (`1080p`, `720p`, `480p`): `bestvideo[height<=h]+bestaudio/best[height<=h]/best[height<=h]/best` (with FFmpeg) or `best[height<=h]/best` (without FFmpeg).
  - Container merge: `ydl_opts['merge_output_format'] = format_option` (validated against `['mp4', 'mkv', 'webm', 'mov']`, default `'mp4'`).
- **Audio Mode:**
  - `ydl_opts['format'] = 'bestaudio/best'`.
  - Requires FFmpeg; configures postprocessor `FFmpegExtractAudio` with `preferredcodec` (`mp3`, `m4a`, `wav`) and `preferredquality` (`128`, `192`, `256`, `320`).
- **Thumbnails:** Fetched directly via `requests.get(thumb_url)` (with `maxresdefault.jpg` -> `hqdefault.jpg` fallback).

### Design Lesson for LocalGrab
- Always check `shutil.which('ffmpeg')` before attempting `bestvideo+bestaudio` merges or audio extraction. If FFmpeg is missing, surface a clear warning in Doctor/UI and either fall back to progressive `best` or block audio conversion with an actionable error.

---

## 4. JS Runtime, PO-Token Setup & Cookies (`backend/app/extraction/ytdlp_client.py`)

`configure_ytdlp_options(ydl_opts, settings)` centralizes `yt-dlp` options:

1. **JS Runtime (EJS):** Sets `ydl_opts['js_runtimes'] = {'node': {}}` so `yt-dlp` + `yt-dlp-ejs` can solve YouTube's `n`-challenge / signature scripts.
2. **PO Token Provider:** Checks `POT_PROVIDER_URL` / `BGUTIL_POT_PROVIDER_URL`. When set, configures:
   ```python
   ydl_opts['extractor_args']['youtubepot-bgutilhttp'] = {'base_url': [pot_provider_url]}
   ydl_opts['extractor_args']['youtube']['player_client'] = [chosen_client, 'web', 'default']
   ```
3. **Player Clients & Cookies:**
   - Notes from `yt-dlp` source (`_DEFAULT_AUTHED_CLIENTS = ('tv_downgraded', 'web_safari')`, `_DEFAULT_CLIENTS = ('android_vr', 'web_safari')`): `android` and `ios` clients do **not** support cookies in `yt-dlp`.
   - When cookies are enabled, `configure_ytdlp_options` avoids `android`/`ios` and uses `['default', 'web_safari']`.
   - `SafeYoutubeDL` subclasses `YoutubeDL` to:
     - Catch `(OSError, PermissionError)` in `save_cookies()`.
     - Catch cookie decryption/loading errors (`dpapi`, `decrypt`, `keyring`, `permission denied`) when `cookiesfrombrowser` is used and retry without browser cookies.
     - Catch `"failed to extract any player response"` / stale cookie errors when `cookiefile` is used and retry without `cookiefile`.

### Server-Specific vs. LocalGrab
- **Server-Specific:** `is_render` / `is_headless` checks, `/etc/secrets/cookies.txt` copying, server-hosted `POT_PROVIDER_URL` as a primary workaround for datacenter IPs.
- **LocalGrab Lesson:** On a user's residential machine, `yt-dlp` works best with default clients + an installed JS runtime (Deno/Node/QuickJS/Bun) + optional PO-token provider add-on. Cookies should be **off by default** and strictly opt-in with clear risk disclosure.

---

## 5. Rate Limiting

- **Download Speed Throttling:** `parse_rate_limit(rate_limit_str)` converts human strings (`500K`, `2M`, `1.5MB`) into bytes/sec (`float`) for `ydl_opts['ratelimit']`.
- **HTTP API Rate Limiting:** Flask-Limiter (`RATELIMIT_STORAGE_URI`) limits HTTP endpoints—server-specific and unnecessary over Chrome Native Messaging stdio.

---

## 6. Job Handling & Cancellation

- **Progress Hook (`DownloadProgressHook`):**
  - Registered via `ydl_opts['progress_hooks']`.
  - Computes `percent`, `speed`, `eta`, `downloaded_bytes`, `total_bytes`.
  - Throttles updates (`now - last_update_time >= 1.0` or percent change) and checks cancellation state, raising `CancelledError` inside the hook to abort `yt-dlp` cleanly.
- **Cleanup:** `cleanup_temp_files` deletes `temp_{history_id}_*` files on cancellation or failure.
- **Orphaned Jobs:** On server startup, `app/__init__.py` marks leftover `processing`/`queued` jobs as failed.

### Design Lesson for LocalGrab
- Raising a custom `CancelledError` inside `yt-dlp`'s `progress_hooks` is the cleanest way to abort an active download immediately.
- Throttling progress messages (e.g., ~4/sec = 250 ms) is essential in Native Messaging to stay responsive without flooding the 1 MB stdout pipe.
- Temp files should use a job-scoped prefix or staging `.part` / temp directory and be cleaned up on cancel/error.

---

## 7. Error Handling & Normalization

Both `video_jobs.py` and `download_controller.py` map raw `yt-dlp` exception strings to normalized error categories:

- `YOUTUBE_AUTHENTICATION_REQUIRED` (`confirm you're not a bot`, `sign in to confirm`, `login_required`)
- `AGE_RESTRICTED` (`age restricted`, `confirm your age`)
- `PRIVATE_VIDEO` (`private video`)
- `VIDEO_UNAVAILABLE` (`video unavailable`, `not available`, `unavailable`)
- `FORMAT_UNAVAILABLE` (`requested format not available`, `no video formats`)
- `FFMPEG_ERROR` (`ffmpeg`)
- `NETWORK_ERROR` (`network`, `connection`, `http error`)
- `DOWNLOAD_ERROR` (fallback)

### Design Lesson for LocalGrab
- Normalizing raw `yt-dlp` tracebacks into structured error codes + human-readable messages is a strong UX pattern. In LocalGrab, we should also explicitly detect **live streams** (`is_live`) and refuse them gracefully with a dedicated code (`LIVE_STREAM_UNSUPPORTED`), plus surface `MISSING_FFMPEG`, `JS_RUNTIME_MISSING`, and `CANCELLED`.

