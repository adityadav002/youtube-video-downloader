# LocalGrab

Personal-use Chrome Manifest V3 extension + local Python Native Messaging helper for downloading YouTube videos using `yt-dlp` and `FFmpeg`.

- **100% Local:** No HTTP server, no database, no cloud backend, no analytics.
- **Zero Store Submission:** Designed exclusively to be loaded unpacked via `chrome://extensions`.

---

## Prerequisites

1. **Python 3.12+**
2. **FFmpeg** on `PATH` (required for merging 1080p+/4K MP4 video+audio and extracting M4A/MP3 audio)
3. **A JavaScript runtime** on `PATH` (`deno` recommended, or `node` / `qjs` / `bun`) — required by modern `yt-dlp` for YouTube challenge solving
4. **Google Chrome** or **Chromium**

---

## Installation

### 1. Build the Extension
```bash
cd extension
npm install
npm run build
```

### 2. Load Unpacked in Chrome / Chromium
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `localgrab/extension/.output/chrome-mv3`.
3. Because `manifest.json` includes a pinned `"key"`, your Extension ID is fixed to `bcdcjdlfghpoklnkhimikdijbpbokleo`.

### 3. Install the Native Messaging Host

**Windows (PowerShell):**
```powershell
.\installer\install.ps1
```
*(Registers `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.localgrab.host` and `Chromium`, creates `host/.venv`, and generates `host/localgrab-host.bat`.)*

**macOS / Linux:**
```bash
chmod +x installer/install.sh installer/uninstall.sh
./installer/install.sh
```
*(Installs `com.localgrab.host.json` to Chrome/Chromium's per-user `NativeMessagingHosts` directory and creates `host/.venv`.)*

### Uninstall
- Windows: `.\installer\uninstall.ps1`
- macOS / Linux: `./installer/uninstall.sh`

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

## Troubleshooting

- **"Native helper is not connected":**
  Run `installer/install.ps1` (Windows) or `installer/install.sh` (macOS/Linux), then reload the extension in `chrome://extensions` and click **Reconnect** in the **Doctor** tab.
- **403 / Bot Check / Player Response errors:**
  1. Open the **Doctor** tab and click **Update yt-dlp**.
  2. Ensure a JS runtime (`deno` or `node`) is listed under **JS Runtimes (EJS)**.
  3. Optionally enable a local PO-token provider (`bgutil-ytdlp-pot-provider` on `127.0.0.1:4416`) or opt into browser cookies in **Settings** (disabled by default).
- **Audio extraction fails or video is capped at 360p/720p:**
  Check **Doctor** to verify `FFmpeg` is installed and on your system `PATH`.

---

## Known Limits

- **YouTube Changes:** YouTube frequently updates its player scripts and bot-detection mechanisms, which can temporarily break `yt-dlp`. Use the **Update yt-dlp** button in the **Doctor** tab to pull the latest `yt-dlp` release.
- **Scope:** Single videos and Shorts only. Playlists, channels, and live streams are out of scope.
- **No DRM / Paywalls:** Encrypted, DRM-protected, private, or members-only streams are not supported.

---

## Legal & Terms of Service Notice

YouTube's Terms of Service restrict downloading videos without authorization. **LocalGrab** is intended strictly for personal use on videos that you own, have explicit permission to download, or that are licensed for reuse (such as Creative Commons).

