#!/bin/bash
set -euo pipefail

fail() {
  printf '\n%s\n' "$1" >&2
  shift
  [ $# -eq 0 ] || printf '%s\n' "$@" >&2
  exit 1
}

if [ "$(uname -s)" != "Darwin" ]; then
  fail "The local runner needs a Mac, so tests cannot run on this computer." \
    "The editor itself works in any Chromium browser: load the 'extension' folder in chrome://extensions."
fi
if [ "$(id -u)" -eq 0 ]; then
  fail "Run this without sudo. The runner belongs to your own user account."
fi

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
LABEL="com.cf_side_editor.runner"
SERVER_JS="$REPO_DIR/native-host/server.js"
MANIFEST_JSON="$REPO_DIR/extension/manifest.json"
TOKEN_FILE="$HOME/.cf-side-editor/server-token"
EXT_TOKEN_FILE="$REPO_DIR/extension/local-token.json"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST_PATH="$PLIST_DIR/$LABEL.plist"
LOG_DIR="$HOME/.cf-side-editor"
NODE_BIN="${CFSE_NODE:-/opt/homebrew/bin/node}"
MIN_NODE=18
# The extension only talks to 27125. Another port is for the tests.
PORT="${CFSE_PORT:-27125}"

# macOS keeps background programs out of these folders, so the runner could never start from there.
shopt -s nocasematch
case "$(cd "$REPO_DIR" && pwd -P)/" in
  "$(cd "$HOME" && pwd -P)"/Desktop/* | "$(cd "$HOME" && pwd -P)"/Documents/* | "$(cd "$HOME" && pwd -P)"/Downloads/* | "$(cd "$HOME" && pwd -P)/Library/Mobile Documents"/*)
    fail "macOS does not let the runner work from Desktop, Documents, Downloads or iCloud Drive." \
      "This folder is $REPO_DIR" \
      "Move it to your home folder, then run install.sh again from there."
    ;;
esac
shopt -u nocasematch

if [ ! -x "$NODE_BIN" ]; then
  NODE_BIN="$(command -v node || true)"
  case "$NODE_BIN" in
    "" | /usr/local/* | /opt/homebrew/*) ;;
    # Version managers put a shortcut in PATH that can disappear, so ask Node itself where it is.
    *) NODE_BIN="$("$NODE_BIN" -p process.execPath 2>/dev/null || true)" ;;
  esac
fi
if [ -z "$NODE_BIN" ]; then
  fail "Node.js is missing. The local runner needs it." \
    "Get it from https://nodejs.org (the LTS version), or with Homebrew: brew install node" \
    "Then run this again."
fi
if ! "$NODE_BIN" -e "process.exit(parseInt(process.versions.node, 10) >= $MIN_NODE ? 0 : 1)"; then
  fail "Node.js $("$NODE_BIN" --version) is too old. The local runner needs version $MIN_NODE or newer." \
    "Get the LTS version from https://nodejs.org, then run this again."
fi
if [ ! -f "$MANIFEST_JSON" ] || [ ! -f "$SERVER_JS" ]; then
  fail "Some files are missing from $REPO_DIR" "Download CF Side Editor again and run install.sh from the whole folder."
fi

# Only a warning: Python solutions run without a C++ compiler, and one can be added later.
if ! xcode-select -p >/dev/null 2>&1 && ! ls /opt/homebrew/bin/g++-* >/dev/null 2>&1 && ! ls /usr/local/bin/g++-* >/dev/null 2>&1; then
  echo "No C++ compiler found. To run C++ tests, install one:"
  echo "  xcode-select --install      Apple's compiler"
  echo "  brew install gcc            GCC, which also has <bits/stdc++.h>"
  echo ""
fi

# Compute pinned extension ID from manifest.json "key" (or accept optional override arg)
if [ "${1:-}" != "" ]; then
  EXT_ID="$1"
  if ! [[ "$EXT_ID" =~ ^[a-p]{32}(,[a-p]{32})*$ ]]; then
    fail "'$EXT_ID' is not an extension id. Copy it from chrome://extensions."
  fi
else
  EXT_ID="$("$NODE_BIN" -e "
    const fs = require('fs');
    const crypto = require('crypto');
    const m = JSON.parse(fs.readFileSync(process.argv[1], 'utf8'));
    if (!m.key) process.exit(1);
    const hash = crypto.createHash('sha256').update(Buffer.from(m.key, 'base64')).digest('hex').slice(0, 32);
    console.log([...hash].map(c => String.fromCharCode(97 + parseInt(c, 16))).join(''));
  " "$MANIFEST_JSON")"
fi

mkdir -p "$HOME/.cf-side-editor/solutions" "$PLIST_DIR"
# Your solutions and the key of the runner are nobody else's business on a shared Mac
chmod 700 "$HOME/.cf-side-editor"

# Generate (or reuse) a 256-bit shared secret token for 127.0.0.1 daemon auth
if [ -f "$TOKEN_FILE" ] && [ -s "$TOKEN_FILE" ]; then
  TOKEN="$(cat "$TOKEN_FILE" | tr -d '[:space:]')"
else
  TOKEN="$("$NODE_BIN" -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  umask 077
  printf '%s\n' "$TOKEN" > "$TOKEN_FILE"
fi
chmod 600 "$TOKEN_FILE"

umask 077
printf '{\n  "token": "%s"\n}\n' "$TOKEN" > "$EXT_TOKEN_FILE"
chmod 600 "$EXT_TOKEN_FILE"

# Remove any legacy Native Messaging manifests so macOS never spawns compilers
# as a quarantined child of Google Chrome.app (which triggers Gatekeeper popups).
LEGACY_TARGETS=(
  "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/$LABEL.json"
  "$HOME/Library/Application Support/Google/Chrome Beta/NativeMessagingHosts/$LABEL.json"
  "$HOME/Library/Application Support/Google/Chrome Canary/NativeMessagingHosts/$LABEL.json"
  "$HOME/Library/Application Support/Chromium/NativeMessagingHosts/$LABEL.json"
  "$HOME/Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts/$LABEL.json"
  "$HOME/Library/Application Support/Arc/User Data/NativeMessagingHosts/$LABEL.json"
)
for f in "${LEGACY_TARGETS[@]}"; do
  if [ -f "$f" ]; then
    rm -f "$f"
    echo "Removed legacy Native Messaging manifest -> $f"
  fi
done

# Folder names may hold characters that mean something in XML
xml() {
  printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'
}

# Write LaunchAgent plist so launchd runs server.js directly in your login session
# (outside Chrome's quarantine process hierarchy, eliminating Gatekeeper popups).
cat > "$PLIST_PATH" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(xml "$NODE_BIN")</string>
    <string>$(xml "$SERVER_JS")</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>CFSE_PORT</key>
    <string>$(xml "$PORT")</string>
    <key>CFSE_TOKEN_FILE</key>
    <string>$(xml "$TOKEN_FILE")</string>
    <key>CFSE_EXT_ID</key>
    <string>$(xml "$EXT_ID")</string>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$(xml "$LOG_DIR/daemon.log")</string>
  <key>StandardErrorPath</key>
  <string>$(xml "$LOG_DIR/daemon.err.log")</string>
</dict>
</plist>
EOF

UID_NUM="$(id -u)"
launchctl bootout "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
# bootout returns before the old runner is gone, and bootstrap fails until it is
for _ in $(seq 1 50); do
  launchctl print "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || break
  sleep 0.2
done
launchctl bootstrap "gui/$UID_NUM" "$PLIST_PATH"
launchctl kickstart -k "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true

# Verify daemon came up cleanly. The first answer takes a moment, as it looks for compilers.
RUNNING=""
for _ in $(seq 1 10); do
  sleep 0.6
  if curl -fsS -H "X-CFSE-Token: $TOKEN" "http://127.0.0.1:$PORT/ping" >/dev/null 2>&1; then
    RUNNING=1
    break
  fi
done
if [ -n "$RUNNING" ]; then
  echo "Runner daemon is running on http://127.0.0.1:$PORT (LaunchAgent: $LABEL)"
else
  echo "WARNING: Daemon did not respond yet. Check $LOG_DIR/daemon.err.log" >&2
fi

echo ""
echo "Done!"
echo "Extension ID : $EXT_ID"
echo "LaunchAgent  : $PLIST_PATH"
echo "Token synced : $EXT_TOKEN_FILE"
if [ -z "${CFSE_NO_STEPS:-}" ]; then
  echo ""
  echo "Next steps:"
  echo "  1. Open chrome://extensions and click the Reload button on 'CF Side Editor'"
  echo "     (first time: turn on Developer mode, click Load unpacked and pick $REPO_DIR/extension)"
  echo "  2. Refresh your problem tab and click Run"
fi
