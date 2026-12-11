#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
HOST_DIR="$REPO_ROOT/host"

OS_NAME="$(uname -s)"
TARGET_FILES=()
if [ "$OS_NAME" = "Darwin" ]; then
  TARGET_FILES+=(
    "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.vidora.host.json"
    "$HOME/Library/Application Support/Chromium/NativeMessagingHosts/com.vidora.host.json"
    "$HOME/Library/Application Support/Microsoft Edge/NativeMessagingHosts/com.vidora.host.json"
    "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.localgrab.host.json"
    "$HOME/Library/Application Support/Chromium/NativeMessagingHosts/com.localgrab.host.json"
  )
else
  TARGET_FILES+=(
    "$HOME/.config/google-chrome/NativeMessagingHosts/com.vidora.host.json"
    "$HOME/.config/chromium/NativeMessagingHosts/com.vidora.host.json"
    "$HOME/.config/microsoft-edge/NativeMessagingHosts/com.vidora.host.json"
    "$HOME/.config/google-chrome/NativeMessagingHosts/com.localgrab.host.json"
    "$HOME/.config/chromium/NativeMessagingHosts/com.localgrab.host.json"
  )
fi

for f in "${TARGET_FILES[@]}"; do
  if [ -f "$f" ]; then
    rm -f "$f"
    echo "[OK] Removed $f"
  fi
done

for launcher in "$HOST_DIR/vidora-host.sh" "$HOST_DIR/localgrab-host.sh"; do
  if [ -f "$launcher" ]; then
    rm -f "$launcher"
    echo "[OK] Removed $launcher"
  fi
done

echo "Vidora native host uninstalled."
