#!/usr/bin/env bash
set -euo pipefail

EXTENSION_ID="${1:-bcdcjdlfghpoklnkhimikdijbpbokleo}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
HOST_DIR="$REPO_ROOT/host"
VENV_DIR="$HOST_DIR/.venv"
VENV_PYTHON="$VENV_DIR/bin/python"
LAUNCHER_PATH="$HOST_DIR/vidora-host.sh"
TEMPLATE_PATH="$SCRIPT_DIR/com.vidora.host.json.template"

echo "=== Vidora Native Host Installer (macOS / Linux) ==="

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "[WARN] ffmpeg not found on PATH. Merging MP4 and extracting M4A/MP3 audio require FFmpeg."
  echo "Fix: macOS -> 'brew install ffmpeg' | Ubuntu/Debian -> 'sudo apt install ffmpeg'"
else
  echo "[OK] ffmpeg found at $(command -v ffmpeg)"
fi

JS_FOUND=0
for rt in deno node qjs bun; do
  if command -v "$rt" >/dev/null 2>&1; then
    echo "[OK] JS runtime found: $rt"
    JS_FOUND=1
    break
  fi
done
if [ "$JS_FOUND" -eq 0 ]; then
  echo "[WARN] No JS runtime (deno, node, qjs, bun) found on PATH."
  echo "Fix: Install Deno (https://deno.land) or Node.js (https://nodejs.org)."
fi

BUNDLED_BIN=""
for candidate in "$HOST_DIR/vidora-host" "$HOST_DIR/dist/vidora-host"; do
  if [ -x "$candidate" ]; then
    BUNDLED_BIN="$candidate"
    break
  fi
done

if [ -n "$BUNDLED_BIN" ]; then
  echo "[OK] Using bundled host binary: $BUNDLED_BIN"
  HOST_EXECUTABLE="$BUNDLED_BIN"
else
  if ! command -v python3 >/dev/null 2>&1; then
    echo "[ERROR] python3 is not installed."
    echo "Fix: macOS -> 'brew install python@3.12' | Ubuntu/Debian -> 'sudo apt install python3 python3-venv'"
    exit 1
  fi
  PY_VER="$(python3 -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")')"
  echo "[OK] python3 $PY_VER"

  if [ ! -x "$VENV_PYTHON" ]; then
    echo "Creating virtual environment in $VENV_DIR..."
    python3 -m venv "$VENV_DIR"
  fi

  echo "Installing/updating host Python dependencies (yt-dlp)..."
  "$VENV_PYTHON" -m pip install --upgrade pip
  "$VENV_PYTHON" -m pip install -r "$HOST_DIR/requirements.txt"

  cat > "$LAUNCHER_PATH" <<EOF
#!/usr/bin/env bash
export PYTHONPATH="$HOST_DIR"
exec "$VENV_PYTHON" -m localgrab_host.host "\$@"
EOF
  chmod +x "$LAUNCHER_PATH"
  HOST_EXECUTABLE="$LAUNCHER_PATH"
fi

OS_NAME="$(uname -s)"
TARGET_DIRS=()
if [ "$OS_NAME" = "Darwin" ]; then
  TARGET_DIRS+=(
    "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
    "$HOME/Library/Application Support/Chromium/NativeMessagingHosts"
  )
else
  TARGET_DIRS+=(
    "$HOME/.config/google-chrome/NativeMessagingHosts"
    "$HOME/.config/chromium/NativeMessagingHosts"
  )
fi

for dir in "${TARGET_DIRS[@]}"; do
  mkdir -p "$dir"
  MANIFEST_OUT="$dir/com.vidora.host.json"
  sed -e "s|__HOST_PATH__|$HOST_EXECUTABLE|g" \
      -e "s|__EXTENSION_ID__|$EXTENSION_ID|g" \
      "$TEMPLATE_PATH" > "$MANIFEST_OUT"
  echo "[OK] Installed $MANIFEST_OUT"
  rm -f "$dir/com.localgrab.host.json"
done

echo "Installation complete! Reload Vidora in chrome://extensions."
