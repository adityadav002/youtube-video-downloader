# Vidora

Personal-use Chrome Manifest V3 extension + standalone Native Messaging helper (`com.vidora.host`) powered by `yt-dlp` and `FFmpeg`.

- **100% Local:** No HTTP server, no database, no cloud backend, no telemetry. See [PRIVACY.md](PRIVACY.md).
- **Unpacked Distribution Only:** Google's Chrome Web Store policy prohibits extensions that download YouTube videos, and Chrome restricts self-hosted `.crx` installs to enterprise policies. Therefore, the supported install path is **Load unpacked** from a permanent local folder.

---

## Setup in 3 Steps

### Step 1: Install (Windows, macOS, or Linux)
- **Windows (Recommended — no Python required):** Download and run `Vidora-Setup-<version>.exe` from [GitHub Releases](https://github.com/adityadav002/youtube-video-downloader/releases/latest) (per-user install to `%LOCALAPPDATA%\Vidora`, no admin needed). It registers the native host, offers to install `FFmpeg` and `Deno` via `winget` if missing, copies the extension path to your clipboard, and opens `chrome://extensions`.
- **From source (all platforms):**
  1. Ensure **FFmpeg** and a JS runtime (**Deno** or **Node.js**) are on `PATH`.
  2. Build the extension (`cd extension && npm install && npm run build`).
  3. Run `.\installer\install.cmd` (Windows) or `./installer/install.sh` (macOS/Linux).

### Step 2: Load Unpacked in Chrome
1. Open `chrome://extensions` and enable **Developer mode** (top-right).
2. Click **Load unpacked** and select `%LOCALAPPDATA%\Vidora\extension` (Windows) or `extension/.output/chrome-mv3` (from source).
3. **Chrome unpacked extension warning:** Chrome periodically displays a *"Disable developer mode extensions"* / developer-mode banner for unpacked extensions. Keep it enabled and do not delete the installed extension folder.

### Step 3: Verify in Doctor
Click the **Vidora** toolbar icon and open the **Doctor** tab to verify the native host, `yt-dlp`, `yt-dlp-ejs`, `FFmpeg`, and JS runtime (`deno` / `node`) are all detected.

*(To uninstall: use Windows **Add or remove programs → Vidora**, or run `.\installer\uninstall.ps1` / `./installer/uninstall.sh`.)*

---

## Updating Vidora
When Vidora notifies you of a new GitHub Release (or when you want to upgrade):
1. Download and re-run the new installer (`Vidora-Setup-*.exe` or `install.sh`).
2. Open `chrome://extensions` and click **Reload** on **Vidora**.

For `yt-dlp` updates alone, click **Update yt-dlp** in the **Doctor** tab (frozen release builds store updated `yt-dlp` wheels in `~/.vidora/yt_dlp_override` without needing Python).

---

## Why Downloads Can Fail

- **Rate Limits / Bot Verification:** Rapid or repeated requests from one IP can trigger YouTube's bot check. Vidora caches metadata (5 min TTL), spaces requests, retries with exponential backoff, and falls back to `mweb`. If it still triggers, wait a few minutes or run an optional local `bgutil-ytdlp-pot-provider` on `127.0.0.1:4416`.
- **Missing JS Runtime (`deno` / `node`):** Modern `yt-dlp` requires an external JS runtime alongside `yt-dlp-ejs` to solve YouTube player challenges. Check **Doctor** for status and install commands.
- **Missing FFmpeg:** 1080p+/4K MP4 merging and M4A/MP3 audio extraction require FFmpeg.
- **Optional Account Cookies:** Cookies are **off by default**. Only needed for age-restricted or members-only videos via **Settings → Connect Account (Optional)** (incognito sign-in or `cookies.txt` import). Using an account can lead to YouTube rate-limits or restrictions—use a secondary account.

---

## Running Tests

- **Python host (`pytest`):** `cd host && pytest`
- **Extension (`vitest` & `tsc`):** `cd extension && npm test && npm run typecheck && npm run build`

---

## Legal & Terms of Service Notice

YouTube's Terms of Service restrict downloading videos without authorization. **Vidora** is intended strictly for personal use on videos that you own, have explicit permission to download, or that are licensed for reuse (such as Creative Commons).

Licensed under the [MIT License](LICENSE).
