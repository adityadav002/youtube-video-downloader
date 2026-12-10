#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
HOST_DIR="$REPO_ROOT/host"

OS_NAME="$(uname -s)"
TARGET_FILES=()
if [ "$OS_NAME" = "Darwin" ]; then
  TARGET_FILES+=(
    "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.localgrab.host.json"
    "$HOME/Library/Application Support/Chromium/NativeMessagingHosts/com.localgrab.host.json"
  )
else
  TARGET_FILES+=(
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

if [ -f "$HOST_DIR/localgrab-host.sh" ]; then
  rm -f "$HOST_DIR/localgrab-host.sh"
  echo "[OK] Removed $HOST_DIR/localgrab-host.sh"
fi

echo "LocalGrab native host uninstalled."

