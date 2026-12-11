"""Constants for the Vidora Native Messaging Host."""

from pathlib import Path

HOST_NAME = "com.vidora.host"
PROTOCOL_VERSION = 1
HOST_VERSION = "0.2.0"

# Pinned extension ID matching extension/wxt.config.ts manifest.key
DEFAULT_EXTENSION_ID = "bcdcjdlfghpoklnkhimikdijbpbokleo"
DEFAULT_ALLOWED_ORIGINS = (
    f"chrome-extension://{DEFAULT_EXTENSION_ID}/",
)

# Chrome Native Messaging limits: 1 MiB host->extension, 64 MiB extension->host
MAX_INBOUND_BYTES = 64 * 1024 * 1024
MAX_OUTBOUND_BYTES = 900_000  # Safely under 1 MiB (1,048,576 bytes)

# Throttle progress notifications to ~4 per second
PROGRESS_INTERVAL_SEC = 0.25

# Cache extract_info results per video_id to avoid redundant YouTube requests
INFO_CACHE_TTL_SEC = 300.0

# Private storage location for optional account cookies & runtime yt-dlp updates
VIDORA_DATA_DIR = Path.home() / ".vidora"
ACCOUNT_COOKIE_FILE = VIDORA_DATA_DIR / "cookies.txt"
YTDLP_OVERRIDE_DIR = VIDORA_DATA_DIR / "yt_dlp_override"

DEFAULT_FILENAME_TEMPLATE = "%(title)s [%(id)s]"
SUPPORTED_PRESETS = ("best_mp4", "video_resolution", "audio_m4a", "audio_mp3")
SUPPORTED_RESOLUTIONS = (2160, 1440, 1080, 720, 480, 360)
SUPPORTED_COOKIES_BROWSERS = ("chrome", "chromium", "edge", "firefox")
