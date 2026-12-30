#!/bin/bash
set -euo pipefail

LABEL="com.cf_side_editor.runner"
REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
PLIST_PATH="$HOME/Library/LaunchAgents/$LABEL.plist"
UNIT="cf-side-editor.service"
UNIT_PATH="$HOME/.config/systemd/user/$UNIT"
AUTOSTART_PATH="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/cf-side-editor.desktop"
DATA_DIR="$HOME/.cf-side-editor"
UID_NUM="$(id -u)"

# Stops the runner on Linux and takes away what starts it.
stop_on_linux() {
  local pid
  if [ -f "$UNIT_PATH" ]; then
    systemctl --user disable --now "$UNIT" >/dev/null 2>&1 || true
  fi
  # Without this file keepalive.js ends itself and the runner
  pid="$(cat "$DATA_DIR/keepalive.pid" 2>/dev/null || true)"
  rm -f "$DATA_DIR/keepalive.pid"
  if [ -n "$pid" ]; then
    for _ in $(seq 1 30); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.2
    done
    # The number may belong to another program by now
    case "$(ps -o args= -p "$pid" 2>/dev/null || true)" in
      *native-host/keepalive.js*) kill -9 "$pid" 2>/dev/null || true ;;
    esac
  fi
  rm -f "$UNIT_PATH" "$(dirname "$UNIT_PATH")/default.target.wants/$UNIT" "$AUTOSTART_PATH" "$DATA_DIR/keepalive.json"
  systemctl --user daemon-reload >/dev/null 2>&1 || true
}

# install.sh uses only this part before it starts a new runner
if [ "$(uname -s)" = "Linux" ]; then
  stop_on_linux
  if [ "${1:-}" = "--stop" ]; then exit 0; fi
  # The runner builds what is in bin itself
  rm -rf "$DATA_DIR/daemon.log" "$DATA_DIR/daemon.err.log" "${DATA_DIR:?}/bin"
fi

rm -f "$HOME/.cf-side-editor/server-token" "$HOME/.cf-side-editor/paired" "$REPO_DIR/extension/local-token.json"

if [ "$(uname -s)" = "Darwin" ]; then
  launchctl bootout "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
  if [ -f "$PLIST_PATH" ]; then
    rm -f "$PLIST_PATH"
    echo "Removed $PLIST_PATH"
  fi

  TARGETS=(
    "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/$LABEL.json"
    "$HOME/Library/Application Support/Google/Chrome Beta/NativeMessagingHosts/$LABEL.json"
    "$HOME/Library/Application Support/Google/Chrome Canary/NativeMessagingHosts/$LABEL.json"
    "$HOME/Library/Application Support/Chromium/NativeMessagingHosts/$LABEL.json"
    "$HOME/Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts/$LABEL.json"
    "$HOME/Library/Application Support/Arc/User Data/NativeMessagingHosts/$LABEL.json"
  )
  for f in "${TARGETS[@]}"; do
    if [ -f "$f" ]; then
      rm -f "$f"
      echo "Removed $f"
    fi
  done
fi

echo "Uninstalled CF Side Editor runner."
echo "Saved templates/solutions in ~/.cf-side-editor were left intact."
echo ""
echo "To remove the rest: click Remove on 'CF Side Editor' in chrome://extensions, then delete this folder:"
echo "  $REPO_DIR"
