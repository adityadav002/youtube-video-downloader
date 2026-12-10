# Vidora (LocalGrab) — Complete Error, Cookie & Deployment Analysis

> **Scope:** Full technical audit of the Vidora Chrome extension (`extension/`), Python Native Messaging host (`host/`), and installers (`installer/`), covering every bug, cookie/bot-verification issue, architectural bottleneck, and public deployment blocker found in the codebase.

---

## 1. Cookie & YouTube Bot-Verification Problems

### 1.1 Chrome & Edge Cookie Database Lock on Windows (`yt-dlp` Error)
- **Where:** `host/localgrab_host/downloader.py` (`_base_ydl_opts`, lines 137–138)
- **Symptom:**
  ```text
  Download failed: [0;31mERROR:[0m [0;31mERROR:[0m Could not copy Chrome cookie database. See https://github.com/yt-dlp/yt-dlp/issues/7271 for more info
  ```
- **Root Cause:**
  - `downloader.py` passes `opts["cookiesfrombrowser"] = (cookies_from_browser,)` directly to `yt-dlp`.
  - On Windows, **Chrome** and **Edge** hold an exclusive file lock on their SQLite `Cookies` database while the browser is running, and newer Chrome versions use **App-Bound Encryption** (DPAPI + Windows service).
  - Because Vidora is a Chrome extension, Chrome is *always* running when the user clicks download, so `cookiesfrombrowser=("chrome",)` fails on Windows.

### 1.2 No Automatic Fallback When Cookie Reading Fails
- **Where:** `host/localgrab_host/downloader.py` (`get_info`, `_run_job`)
- **Problem:**
  - Unlike the reference pattern documented in `ANALYSIS.md` (§4, `SafeYoutubeDL`), `downloader.py` does not catch cookie-load/decryption errors (`Could not copy ... cookie database`, `dpapi`, `decrypt`, `keyring`) or retry without cookies.
  - Once a user selects `Chrome` in Settings, *every* `get_info` and download request fails immediately—even for public videos that might succeed without cookies.

### 1.3 Why First Video Works, Then Bot Verification Appears
- **Where:** `host/localgrab_host/downloader.py` + `extension/entrypoints/popup/App.tsx` (lines 122–157)
- **Root Cause:**
  1. YouTube dynamically rate-limits unauthenticated `yt-dlp` requests per IP. One request may succeed, and subsequent requests from the same IP trigger `"Sign in to confirm you're not a bot"`.
  2. **Popup `get_info` amplification:** Every time the user opens the popup on a YouTube tab, `App.tsx` automatically calls `get_info` (`ydl.extract_info(url, download=False)`). When the user clicks **Download Video**, `_run_job` calls `ydl.extract_info(job.url, download=False)` *again* (line 389), and then `ydl.extract_info(job.url, download=True)` (line 401). That is **3 YouTube extraction calls** for a single video download, accelerating bot detection.

### 1.4 No `player_client` Strategy for Authenticated vs. Unauthenticated Requests
- **Where:** `host/localgrab_host/downloader.py` (`_base_ydl_opts`, lines 117–140)
- **Problem:**
  - `downloader.py` does not set `extractor_args["youtube"]["player_client"]`.
  - Certain `yt-dlp` clients (e.g., `android`, `ios`) do not support cookies, while `tv` / `web_safari` / `mweb` behave differently under bot checks. There is no client fallback logic when YouTube rejects a request.

### 1.5 No Extension Cookie Bridge or `cookies.txt` File Option
- **Where:** `extension/wxt.config.ts`, `extension/entrypoints/popup/App.tsx`, `host/localgrab_host/protocol.py`
- **Problem:**
  - Users who do not have Firefox and do not want to run `bgutil-ytdlp-pot-provider` on `127.0.0.1:4416` have no working cookie path on Windows Chrome.
  - A Chrome extension *can* read YouTube cookies directly via `chrome.cookies.getAll(...)` (with `"cookies"` permission) without hitting Windows' SQLite lock or App-Bound Encryption, and pass them ephemerally to the host—but this is not implemented.
  - There is also no `cookies.txt` file path option in Settings as a manual fallback.

### 1.6 Error Classification Gaps for Cookie & ANSI Output
- **Where:** `host/localgrab_host/errors.py` (lines 22–95)
- **Problems:**
  1. **ANSI escape codes in UI:** `yt-dlp` formats errors with ANSI sequences (`[0;31mERROR:[0m`). `classify_ytdlp_error` passes `msg` straight through in `f"Download failed: {msg}"`, leaking raw escape codes into the popup UI.
  2. **Cookie errors unclassified:** `"Could not copy Chrome cookie database"` and DPAPI/keyring failures fall through to generic `DOWNLOAD_ERROR` instead of a dedicated `COOKIE_READ_ERROR` with actionable instructions.

---

## 2. Native Messaging Host (`host/`) Bugs & Architectural Issues

### 2.1 Single-Threaded Stdin Loop Blocks Commands During Long Operations
- **Where:** `host/localgrab_host/host.py` (`main`, lines 121–136)
- **Problem:**
  - `main()` reads a message from `stdin` and calls `handle_message(raw_msg, manager)` synchronously before reading the next message.
  - `get_info`, `list_formats`, and especially `update_ytdlp` (`timeout=180` seconds in `doctor.py:101`) block the main loop.
  - While `update_ytdlp` or a slow `get_info` is running, **`cancel`**, **`ping`**, **`get_status`**, and **`start_download`** requests cannot be processed until the blocking call finishes.

### 2.2 Partial File Cleanup Fails When Custom Filename Templates Omit `%(id)s`
- **Where:** `host/localgrab_host/downloader.py` (lines 284, 459–466)
- **Problem:**
  - `temp_prefix = f".localgrab_{job.job_id}_"` is created in `_run_job`, but never passed to `yt-dlp` (e.g., via `paths` or `outtmpl`).
  - `_cleanup_partial_files` checks `(video_id in item and item.endswith(".part")) or item.startswith(temp_prefix)`.
  - If the user changes **Filename Template** in Settings to something without `%(id)s` (like `%(title)s`), cancelled downloads leave `.part` files behind.

### 2.3 `open_folder` Breaks If User Changes Download Folder Between Jobs
- **Where:** `host/localgrab_host/doctor.py` (`open_folder`, lines 125–131) & `extension/entrypoints/popup/App.tsx` (line 246)
- **Problem:**
  - `open_folder` confines `target_path` to `resolve_download_dir(download_dir)`.
  - `DownloadJob` in `extension/src/types.ts` has `download_dir?: string`, and `downloader.py:101` serializes `download_dir` as `str(self.download_dir)`. However, if a user later changes `settings.downloadDir` or an older history entry lacks `download_dir`, `open_folder` checks against the *new* `download_dir` and throws `PATH_SECURITY_ERROR`.

### 2.4 Non-Atomic Concurrency Limit Update
- **Where:** `host/localgrab_host/downloader.py` (`start_download`, line 214)
- **Problem:**
  - `self._concurrency_limit = int(params.get("concurrency", 2))` is assigned outside `self._slot_cond` without acquiring the condition lock, and only updates when a new download starts.

### 2.5 Absolute Paths Hardcoded at Install Time
- **Where:** `installer/install.ps1` (lines 69–81), `installer/install.sh` (lines 58–86)
- **Problem:**
  - `localgrab-host.bat` / `localgrab-host.sh` and `com.localgrab.host.json` bake in absolute paths to `host/` and `.venv/`.
  - Moving or renaming the folder breaks Native Messaging silently until the user re-runs the installer.

---

## 3. Chrome Extension (`extension/`) Bugs & UX Issues

### 3.1 Reconnect & Session State Desync After Browser/Host Restart
- **Where:** `extension/entrypoints/background.ts` (lines 63–65, 215–229)
- **Problem:**
  - Active jobs are stored in `browser.storage.session`, while `host.py` keeps `self._jobs` only in memory.
  - If the native host crashes or restarts while a download is active, `get_status` on reconnect returns `jobs: []`. `queueReducer` (`SYNC_HOST_JOBS`) may leave stale or inconsistent job states if `session` storage still holds old active jobs, or lose active progress if Chrome restarts.

### 3.2 External Google Fonts Dependency in a "100% Local" Extension
- **Where:** `extension/entrypoints/popup/index.html` (lines 6–11)
- **Problem:**
  - The popup loads `Inter` and `Chivo Mono` from `https://fonts.googleapis.com`.
  - If the user is offline, behind a strict firewall/DNS blocker, or uses a Chromium build that restricts external font requests in extension popups, the popup falls back to system fonts after a network timeout. Bundling local `.woff2` font files (e.g., via `@fontsource/inter` and `@fontsource/chivo-mono`) makes the UI 100% offline-ready.

### 3.3 Incomplete Rebrand (`Vidora` vs `LocalGrab`)
- **Where:**
  - `extension/package.json` (`"name": "localgrab-extension"`)
  - `extension/entrypoints/background.ts` (line 198: `"Ensure the LocalGrab host is installed."`)
  - `extension/entrypoints/popup/App.tsx` (lines 601, 607: `~/Downloads/LocalGrab`)
  - `extension/src/types.ts` (`com.localgrab.host`)
  - `README.md`, `docs/`, `host/`, `installer/`
- **Impact:** Users see "Vidora" in Chrome's toolbar and popup header, but "LocalGrab" in error messages, default folder paths, and installer scripts. (Note: changing `com.localgrab.host` requires re-running `install.ps1`/`install.sh` so Chrome's registry/manifest matches.)

---

## 4. Problems When Deploying for Everyone to Use (Public Distribution)

### 4.1 Chrome Web Store Policy Block (Cannot Publish to CWS)
- **Issue:** Google's Chrome Web Store Developer Program Policies **prohibit** extensions that download YouTube videos. Any submission of a YouTube downloader to the Chrome Web Store is routinely rejected or removed.
- **Consequence:** You cannot offer a 1-click Chrome Web Store install link. Distribution must be via **GitHub Releases** (or a project website) using **Developer Mode → Load unpacked**.

### 4.2 High Setup Friction for Non-Technical Users
To use Vidora today, every user must manually:
1. Download and extract the extension folder.
2. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked** on `extension/.output/chrome-mv3`.
3. Install **Python 3.12+** (with `Add Python to PATH`), **FFmpeg**, and a **JS runtime (`deno` or `node`)**.
4. Run `.\installer\install.ps1` (Windows) or `./installer/install.sh` (macOS/Linux) in a terminal.
- **Windows PowerShell Friction:** On many Windows PCs, PowerShell's default `ExecutionPolicy` (`Restricted`) blocks `.\install.ps1` unless run with `powershell -ExecutionPolicy Bypass -File .\install.ps1`. Running `install.ps1` without `.\` also fails.
- **macOS Gatekeeper & Unsigned Binaries:** Downloading scripts from the internet on macOS/Windows can trigger Gatekeeper / SmartScreen warnings.

### 4.3 Pinned Extension ID Dependency
- **Where:** `extension/wxt.config.ts` (`manifest.key`) & `installer/install.ps1` (`$ExtensionId = "bcdcjdlfghpoklnkhimikdijbpbokleo"`)
- **Problem:**
  - Unpacked extensions work with the pinned `"key"`, keeping the ID fixed to `bcdcjdlfghpoklnkhimikdijbpbokleo`.
  - However, if a user or contributor forks/repackages the extension without that `"key"` (or installs in a browser that assigns a different ID), Native Messaging fails with *"Access to the specified native messaging host is forbidden"* until they manually pass their Extension ID to `install.ps1 -ExtensionId <id>`.

### 4.4 No Standalone Native Host Binary or Release Packaging
- **Problem:**
  - The host requires Python 3.12+, `venv`, and `pip install` (requiring internet access during install).
  - There is no PyInstaller/Nuitka standalone binary (`.exe` / `.app` / Linux binary) and no GitHub Actions release pipeline to build downloadable `.zip` release artifacts.

### 4.5 No `LICENSE` File in Repository
- **Problem:**
  - Before making the repo public on GitHub for everyone to download/use, a `LICENSE` file (e.g., MIT) is missing. Without a license, GitHub defaults to "all rights reserved", legally discouraging contributors and redistributors.

### 4.6 YouTube Bot Verification & `yt-dlp` Breakage Over Time
- **Problem:**
  - YouTube frequently changes its player JS and anti-bot checks. Even with `yt-dlp` `2026.12.06` and `node` installed, users on Windows Chrome will hit bot verification and immediately fail on Chrome cookies (`Could not copy Chrome cookie database`).
  - For public users, expecting everyone to install Firefox or run `bgutil-ytdlp-pot-provider` is too much friction.

---

## 5. Recommended Fix Roadmap (Priority Order)

| Priority | Item | Impact |
| :--- | :--- | :--- |
| **P0 (Critical)** | **Add Extension Cookie Bridge (`chrome.cookies`)** + ephemeral temp `cookies.txt` (deleted in `finally`) | Fixes Chrome on Windows while open—no Firefox or PO-token server required |
| **P0 (Critical)** | **Strip ANSI codes** in `errors.py` & classify cookie-DB errors cleanly | Clean, actionable error messages instead of `[0;31mERROR:[0m` |
| **P0 (Critical)** | **Cache `get_info` per `video_id`** in background/popup + skip redundant `extract_info` in `_run_job` | Cuts YouTube requests by 2–3x, reducing bot-check triggers |
| **P1 (High)** | **Make `host.py` handle requests concurrently** (worker threads for `get_info`/`update_ytdlp` + thread-safe `write_message` lock) | Prevents `update_ytdlp` / `get_info` from blocking `cancel` & `ping` |
| **P1 (High)** | **Safe fallback without cookies** when `cookiesfrombrowser` fails on public videos | Prevents total failure when browser cookies are locked |
| **P1 (High)** | **Fix `_cleanup_partial_files`** by setting `paths={"temp": ...}` or job-prefixed temp files | Ensures `.part` cleanup even with custom filename templates |
| **P2 (Deploy)** | **Add `LICENSE`**, bundle fonts locally, and unify `Vidora` naming | Offline-ready UI and clear open-source licensing |
| **P2 (Deploy)** | **Create GitHub Actions release workflow** + single-command Windows `.cmd` wrapper (`powershell -ExecutionPolicy Bypass`) | Makes GitHub Releases easy for non-technical users |

