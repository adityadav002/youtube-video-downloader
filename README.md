# Vidora

Personal-use Chrome Manifest V3 extension + local Python Native Messaging helper (`com.vidora.host`) for downloading YouTube videos using `yt-dlp` and `FFmpeg`.

- **100% Local:** No HTTP server, no database, no cloud backend, no analytics.
- **Unpacked Distribution Only:** Google's Chrome Web Store policy prohibits YouTube video downloaders, so Vidora is distributed via GitHub Releases / source and loaded via **Developer mode -> Load unpacked** in `chrome://extensions`.

---

## Setup in 3 Steps

### Step 1: Install Prerequisites
1. **FFmpeg** on `PATH` (for 1080p+/4K MP4 merging and M4A/MP3 audio):
   - Windows: `winget install Gyan.FFmpeg`
   - macOS: `brew install ffmpeg`
   - Linux: `sudo apt install ffmpeg`
2. **A JavaScript runtime** on `PATH` (`deno` recommended, or `node` / `qjs` / `bun`) for `yt-dlp` YouTube challenge solving:
   - Windows: `winget install DenoLand.Deno`
   - macOS: `brew install deno`
3. *(Source install only)* **Python 3.12+** and **Node.js 20+**. (If using pre-built release binaries from GitHub Releases, Python is not required.)

### Step 2: Load the Extension Unpacked in Chrome
- **From source:**
  ```bash
  cd extension
  npm install
  npm run build
  ```
  *(Or download and unzip `vidora-extension.zip` from GitHub Releases.)*
- Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `extension/.output/chrome-mv3` (or the unzipped folder).
- The Extension ID is pinned to `bcdcjdlfghpoklnkhimikdijbpbokleo` via `manifest.json` `"key"`.

### Step 3: Register the Native Messaging Host
- **Windows:** Double-click `installer\install.cmd` (or run `.\installer\install.cmd` in PowerShell — it runs `install.ps1` with `-ExecutionPolicy Bypass`).
- **macOS / Linux:**
  ```bash
  chmod +x installer/install.sh installer/uninstall.sh
  ./installer/install.sh
  ```
- Reload Vidora in `chrome://extensions` and open the **Doctor** tab to verify all checks pass.

*(To uninstall the native host: run `.\installer\uninstall.ps1` on Windows or `./installer/uninstall.sh` on macOS/Linux.)*

---

## Why Downloads Can Fail

- **YouTube Rate Limits / Bot Verification:** Sending many rapid requests from one IP can trigger YouTube's bot check. Vidora caches video metadata, spaces requests, retries with exponential backoff, and falls back to the `mweb` client. If it still triggers, wait a few minutes or optionally run a local `bgutil-ytdlp-pot-provider` on `127.0.0.1:4416` (auto-detected in **Doctor**).
- **Missing JS Runtime (`deno` / `node`):** Modern `yt-dlp` requires an external JS runtime alongside `yt-dlp-ejs` to solve YouTube player challenges. Open **Doctor** to see detected runtimes, versions, and exact install commands.
- **Missing FFmpeg:** Without FFmpeg, 1080p+/4K video+audio merging and M4A/MP3 audio extraction will fail or fall back to progressive 360p/720p streams.
- **Optional Account Cookies (Age-Restricted / Members-Only):** Cookies are **off by default**. If needed, use **Settings -> Connect Account (Optional)** (incognito sign-in or manual `cookies.txt` import). Using an account can lead to YouTube rate-limits or account restrictions—use a secondary account.

---

## Running Tests

- **Python host (`pytest`):**
  ```bash
  cd host
  pytest
  ```
- **Extension (`vitest` & `tsc`):**
  ```bash
  cd extension
  npm test
  npm run typecheck
  npm run build
  ```

---

## Legal & Terms of Service Notice

YouTube's Terms of Service restrict downloading videos without authorization. **Vidora** is intended strictly for personal use on videos that you own, have explicit permission to download, or that are licensed for reuse (such as Creative Commons). Vidora does not bypass DRM, paywalls, or private/members-only restrictions without an authorized account.
