# Privacy Policy — Vidora

**Vidora** is a 100% local tool. There is no Vidora backend server, no analytics, and no telemetry.

## What Data Stays on Your Device
- **Settings, queue, and download history:** Stored locally in Chrome's `chrome.storage.local` and `chrome.storage.session`.
- **Downloaded media:** Written directly to your chosen local folder (`~/Downloads/Vidora` by default) by the local Native Messaging host.
- **Logs:** Written locally to `~/.vidora/logs/host.log` for troubleshooting. Cookie values are never logged.
- **Optional account cookies:** Off by default. If you explicitly use **Connect Account (Incognito)** or **Import cookies.txt**, cookies are stored locally in `~/.vidora/cookies.txt` with owner-only permissions (`0600`) and deleted immediately when you click **Disconnect**.

## Network Requests
- **Video metadata & downloads:** Performed directly from your machine to YouTube via `yt-dlp`.
- **Optional update check:** At most once every 24 hours, the extension sends a single unauthenticated `GET` request to the GitHub Releases API (`api.github.com/repos/adityadav002/youtube-video-downloader/releases/latest`) to check if a newer version is available. No user identifiers or browsing history are sent.
- **Runtime `yt-dlp` update:** Only when you click **Update yt-dlp** in **Doctor**, the host queries PyPI (`pypi.org`) to download the latest `yt-dlp` wheel.

