# LocalGrab Architecture & Design

> **Status:** Phase 1 Architecture Specification  
> **Architecture:** Chrome Extension (Manifest V3, WXT + React + TypeScript) <-> Native Messaging Host (Python 3.12+, `yt-dlp`, `ffmpeg`) over `stdin`/`stdout`

---

## 1. System Architecture Overview

LocalGrab is a **100% local, zero-server** personal tool:
- **No HTTP server**, **no database**, **no cloud backend**, **no analytics**.
- All metadata extraction and media downloads run locally on the user's machine via Python `yt-dlp` and `ffmpeg`.
- Communication occurs strictly over Chrome's **Native Messaging** stdio pipe.

```text
+----------------------------------+         chrome.runtime         +----------------------------------+
|  Content Script (youtube.com)    |  --->  sendMessage / tab  ---> |  MV3 Background Service Worker   |
|  - Detects video ID & SPA nav    |        events                  |  - Owns connectNative() Port     |
+----------------------------------+                                |  - Reconnects with backoff       |
                                                                    |  - Persists state in             |
+----------------------------------+         chrome.runtime         |    chrome.storage.local/session  |
|  Popup UI (React + TypeScript)   |  <-->  connect / messages <--> |  - Routes requests & events      |
+----------------------------------+                                +-----------------+----------------+
                                                                                      |
                                                                       stdio (4-byte len + UTF-8 JSON)
                                                                                      |
                                                                                      v
                                                                    +----------------------------------+
                                                                    |  Python Native Messaging Host    |
                                                                    |  - Origin check (sys.argv[1])    |
                                                                    |  - Protocol validator            |
                                                                    |  - DownloadManager (ThreadPool)  |
                                                                    |  - yt-dlp library + FFmpeg       |
                                                                    +----------------------------------+
```

---

## 2. Chrome Manifest V3 Native Messaging (Verified Against Official Docs)

### 2.1 `connectNative` vs `sendNativeMessage`
- `chrome.runtime.sendNativeMessage` spawns a new native host process per request and terminates it after a single response. This cannot stream download progress or maintain a download queue.
- **`chrome.runtime.connectNative`** spawns a persistent native host process and returns a `chrome.runtime.Port` for bidirectional streaming (`port.postMessage()`, `port.onMessage`, `port.onDisconnect`). LocalGrab uses `connectNative` exclusively from the background service worker.

### 2.2 Framing & Message Size Limits
- **Wire format:** Each message is prefixed with a **32-bit unsigned integer** length in **native byte order** (`struct.pack("=I", len(payload))` in Python), followed by the UTF-8 encoded JSON payload.
- **Host -> Extension limit:** **1 MB** (`1,048,576` bytes) maximum per single message.
  - LocalGrab enforces a hard safety ceiling well below 1 MB (e.g., truncating long descriptions/format lists if needed) and throttles `download_progress` events to **~4 updates/sec** (`250 ms` interval).
- **Extension -> Host limit:** **64 MiB** per single message.
- **Stdio hygiene:** Nothing other than framed JSON messages may ever be written to `stdout`. All Python/yt-dlp logging is directed to a rotating log file and/or `stderr`.

### 2.3 Origin Pinning & `allowed_origins`
- Chrome requires an explicit `allowed_origins` array in the native host manifest without wildcards:
  ```json
  "allowed_origins": [
    "chrome-extension://<PINNED_EXTENSION_ID>/"
  ]
  ```
- Because the extension is loaded unpacked (`chrome://extensions`), LocalGrab pins a deterministic Extension ID by embedding a `"key"` field in `manifest.json` (configured in `wxt.config.ts`).
- When Chrome launches the native host, it passes the caller's origin (`chrome-extension://<ID>/`) as the first command-line argument (`argv[1]`). The host verifies `argv[1]` matches the allowed origin before entering the read loop (while also handling Windows' optional `--parent-window=<handle>` argument).

### 2.4 Per-OS Native Host Registration
| OS | Browser | Registration Location | Executable Requirement |
|---|---|---|---|
| **Windows** | Chrome | `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.localgrab.host` (Default = manifest path) | `"path"` in manifest must be `.bat` or `.exe` |
| **Windows** | Chromium | `HKCU\Software\Chromium\NativeMessagingHosts\com.localgrab.host` (Default = manifest path) | `"path"` in manifest must be `.bat` or `.exe` |
| **macOS** | Chrome | `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.localgrab.host.json` | Absolute path to executable script (`chmod +x`) |
| **macOS** | Chromium | `~/Library/Application Support/Chromium/NativeMessagingHosts/com.localgrab.host.json` | Absolute path to executable script (`chmod +x`) |
| **Linux** | Chrome | `~/.config/google-chrome/NativeMessagingHosts/com.localgrab.host.json` | Absolute path to executable script (`chmod +x`) |
| **Linux** | Chromium | `~/.config/chromium/NativeMessagingHosts/com.localgrab.host.json` | Absolute path to executable script (`chmod +x`) |

### 2.5 Service Worker Lifetime & State Persistence
- Under Manifest V3, an extension service worker normally terminates after ~30 seconds of inactivity.
- **Verified behavior:** Keeping an active `connectNative()` port open prevents the service worker from terminating while the port remains connected.
- However, if the native host crashes, exits, or the browser restarts, `onDisconnect` fires and module-scope state is lost upon worker termination.
- **Design rule:** The service worker treats `chrome.storage.local` (settings, history, first-run notice acceptance) and `chrome.storage.session` (active tab video IDs, transient queue snapshot) as the source of truth, and reconnects the native port with exponential backoff (`1s -> 2s -> 4s -> ... -> 30s`) on `onDisconnect`.

### 2.6 Permissions & Other Chrome APIs (`cookies`, `host_permissions`, `chrome.downloads`, `sidePanel`)
- **`cookies` permission:** Used **only** when the user explicitly triggers **Settings -> Connect Account (Optional)** to sign into YouTube inside a single isolated incognito window, navigate to `https://www.youtube.com/robots.txt`, read cookies from that incognito `cookieStoreId` only, close the window, and store them in an owner-only `~/.vidora/cookies.txt` file on the local host. It is never used on the user's normal browsing profile.
- **`host_permissions` (`https://*.youtube.com/*`, `https://youtu.be/*`):** Scoped strictly to YouTube domains so the content script can detect single-video/Shorts URLs (including SPA navigation) and the optional incognito flow can read `youtube.com` cookies after sign-in.
- **`chrome.downloads` is not used:** The native host writes directly to the user's configured local folder, avoiding extra permissions and avoiding pushing multi-hundred-MB files over the 1 MB native messaging limit.
- **`sidePanel` is not used:** Keeps the UI focused inside the popup.

---

## 3. Current `yt-dlp` Requirements for YouTube (Verified)

1. **External JS Runtime + EJS (`yt-dlp-ejs`):**
   - Modern `yt-dlp` requires an external JS runtime (`deno` recommended/default, or `node`, `quickjs`, `bun`) alongside `yt-dlp-ejs` to solve YouTube signature and `n`-parameter challenges.
   - LocalGrab's host auto-detects installed JS runtimes (`deno`, `node`, `qjs`, `bun`) on `PATH`, passes `js_runtimes` to `yt-dlp`, and reports detected runtimes in `doctor`.
2. **Proof of Origin (PO) Tokens:**
   - YouTube enforces PO tokens for certain clients/formats. On a local residential IP, `yt-dlp` often works without a PO token provider, but if needed, LocalGrab auto-detects an optional local `bgutil` HTTP PO-token provider (e.g. `http://127.0.0.1:4416` or configured URL) and reports its status in `doctor`.
3. **Cookies:**
   - **Disabled by default.** An opt-in setting allows `cookies_from_browser` or a `cookies.txt` path with a clear warning explaining that exporting/using account cookies carries account-session/rate-limit risks.
4. **FFmpeg:**
   - Required to merge separate high-resolution `bestvideo+bestaudio` streams into MP4/MKV and to extract/transcode audio (`m4a`, `mp3`). Checked via `shutil.which('ffmpeg')` and reported in `doctor`.

---

## 4. Tech Stack & Dependency Justification

### Extension (`localgrab/extension/`)
- **WXT (`wxt`, `@wxt-dev/module-react`)**: Zero-boilerplate MV3 build, native `manifest.key` support, TypeScript, React HMR, and first-class Vitest integration (`wxt/testing/vitest-plugin` + `wxt/testing/fake-browser`). *(No fallback to `@crxjs/vite-plugin` needed unless WXT blocks a requirement).*
- **React 18 + TypeScript**: Component UI and strict protocol typing.
- **Lucide React (`lucide-react`)**: Lightweight tree-shakeable icons.
- **Tailwind CSS**: Utility styling for clean light/dark UI.
- **Vitest + `@testing-library/react` / `happy-dom`** (devDependencies): Unit testing for video ID extraction and state reducers.

### Native Host (`localgrab/host/`)
- **Python 3.12+**
- **`yt-dlp`** (with `yt-dlp-ejs` if installed via `yt-dlp[default]`): Core YouTube metadata & media downloader.
- **`pytest`** (dev/test): Unit tests for framing, protocol validation, URL validation, filename sanitization, and queue/cancel logic.
- **Zero web framework / DB dependencies:** Protocol validation, concurrency (`concurrent.futures.ThreadPoolExecutor`), and JSON framing use Python's standard library.

---

## 5. Risk Register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| **YouTube changes break `yt-dlp`** | High | High | One-click **"Update yt-dlp"** button in Setup/Doctor (`pip install -U yt-dlp`), clear error normalization, and `README.md` Known Limits section. |
| **Missing JS runtime (`deno`/`node`) or `ffmpeg`** | Medium | High | Installers check both and print OS-specific install commands (`winget`/`brew`/`apt`). Doctor screen surfaces exact missing dependency and disables/warns on merge-dependent options. |
| **Native host install friction / wrong extension ID** | Medium | High | Extension ID pinned via `manifest.key`; installers auto-register both Chrome & Chromium and verify manifest JSON. |
| **Stdout corruption breaking Native Messaging** | Medium | High | Redirect `sys.stdout` during `yt-dlp` calls or configure `yt-dlp` `logger` to write exclusively to `stderr`/log file; only `write_message()` writes to the real binary `stdout` buffer. |
| **Service worker restart mid-download** | Medium | Medium | All job state and history are persisted in `chrome.storage.local`/`session`; on reconnect, extension sends `get_status` to sync with the native host. |
| **OS path/registry differences** | Medium | Medium | Separate `install.ps1` (Windows Registry + `.bat` launcher) and `install.sh` (macOS `Library/Application Support` + Linux `~/.config`, `chmod +x`). |

---

## 6. Implementation Plan

1. **Phase 1 (Complete):** `ANALYSIS.md` + `ARCHITECTURE.md`.
2. **Phase 2 (Host):** Implement `localgrab/host/` (framing, protocol schemas & validation, URL/path security, `Doctor`, `DownloadManager` with queue/concurrency/cancel/resume/FFmpeg/error normalization, logging to file/stderr) + `docs/PROTOCOL.md` + `pytest` suite.
3. **Phase 3 (Extension):** Initialize WXT + React + TS project in `localgrab/extension/`, pin `manifest.key`, implement content script (watch + Shorts + SPA nav), service worker (port lifecycle, backoff reconnect, storage persistence), popup UI (first-run ToS notice, video card + license badge, format picker, queue/progress/cancel/retry, history + open folder, settings, Setup/Doctor), and Vitest unit tests.
4. **Phase 4 (Installers):** Implement `localgrab/installer/` (`install.ps1`, `uninstall.ps1`, `install.sh`, `uninstall.sh`, host manifest template).
5. **Phase 5 (Verification & Docs):** Run `pytest`, `vitest`, `wxt build`, write `docs/MANUAL_TEST.md` and `README.md`, and verify all outputs.

