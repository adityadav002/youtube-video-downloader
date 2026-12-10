# LocalGrab Manual Verification Checklist

Run these checks after loading `extension/.output/chrome-mv3` via `chrome://extensions` ("Load unpacked") and running the native host installer (`installer/install.ps1` or `installer/install.sh`).

- [ ] **First-Run Notice:** Opening LocalGrab for the first time displays the Personal Use & Rights Notice; accepting persists across popup re-opens.
- [ ] **Normal Video (`youtube.com/watch?v=...`):** Video card populates thumbnail, title, channel, duration, and License badge (when present in yt-dlp metadata). Downloading `Best Video + Audio (MP4)` completes and `Open Folder` highlights the `.mp4` file.
- [ ] **YouTube Short (`youtube.com/shorts/...`):** Navigating to a Short via YouTube SPA navigation updates the detected video ID and downloads cleanly.
- [ ] **Live Stream:** Opening a live stream shows the `Live Stream (Unsupported)` badge, disables the Download button, and host refuses with `LIVE_STREAM_UNSUPPORTED` if invoked directly.
- [ ] **Age-Restricted Video:** Attempting an age-restricted video without cookies returns a clear, human-readable `AGE_RESTRICTED` error message (no raw stack trace).
- [ ] **Missing FFmpeg:** Temporarily removing `ffmpeg` from `PATH` is reported in the **Doctor** tab; `Audio Only (M4A/MP3)` returns `FFMPEG_MISSING`, and `Best Video + Audio` falls back to progressive stream with a warning.
- [ ] **Missing Host:** Uninstalling the native host (`uninstall.ps1` / `uninstall.sh`) shows `Native Host: Disconnected` with the OS-specific install commands in **Doctor**.
- [ ] **Host Crash / Reconnect:** Killing the Python host process while the extension is open triggers `onDisconnect` and automatic exponential-backoff reconnection (or manual `Reconnect` in Doctor).
- [ ] **Cancel Mid-Download:** Clicking Cancel on an active download aborts `yt-dlp` via `DownloadCancelled`, removes `.part` temp files, and moves the job to History as `Cancelled`.
- [ ] **Service Worker Restart Mid-Download:** Clicking `Inspect views: service worker` -> terminating/reloading the worker while a download is running preserves history/queue in `chrome.storage` and syncs active job status on reconnect via `get_status`.

