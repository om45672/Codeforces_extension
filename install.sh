#!/bin/bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
LABEL="com.cf_side_editor.runner"
SERVER_JS="$REPO_DIR/native-host/server.js"
MANIFEST_JSON="$REPO_DIR/extension/manifest.json"
TOKEN_FILE="$HOME/.cf-side-editor/server-token"
EXT_TOKEN_FILE="$REPO_DIR/extension/local-token.json"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST_PATH="$PLIST_DIR/$LABEL.plist"
LOG_DIR="$HOME/.cf-side-editor"
NODE_BIN="/opt/homebrew/bin/node"
PORT=27125

if [ ! -x "$NODE_BIN" ]; then
  NODE_BIN="$(command -v node || true)"
fi
if [ -z "$NODE_BIN" ]; then
  echo "ERROR: Node.js not found." >&2
  exit 1
fi
if [ ! -f "$MANIFEST_JSON" ]; then
  echo "ERROR: $MANIFEST_JSON not found. Run 'node generate-assets.mjs' first." >&2
  exit 1
fi

# Compute pinned extension ID from manifest.json "key" (or accept optional override arg)
if [ "${1:-}" != "" ]; then
  EXT_ID="$1"
else
  EXT_ID="$("$NODE_BIN" -e "
    const fs = require('fs');
    const crypto = require('crypto');
    const m = JSON.parse(fs.readFileSync('$MANIFEST_JSON', 'utf8'));
    if (!m.key) process.exit(1);
    const hash = crypto.createHash('sha256').update(Buffer.from(m.key, 'base64')).digest('hex').slice(0, 32);
    console.log([...hash].map(c => String.fromCharCode(97 + parseInt(c, 16))).join(''));
  ")"
fi

mkdir -p "$HOME/.cf-side-editor/solutions" "$PLIST_DIR"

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
    <string>$NODE_BIN</string>
    <string>$SERVER_JS</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>CFSE_PORT</key>
    <string>$PORT</string>
    <key>CFSE_TOKEN_FILE</key>
    <string>$TOKEN_FILE</string>
    <key>CFSE_EXT_ID</key>
    <string>$EXT_ID</string>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$LOG_DIR/daemon.log</string>
  <key>StandardErrorPath</key>
  <string>$LOG_DIR/daemon.err.log</string>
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

# Verify daemon came up cleanly
sleep 0.6
if curl -fsS -H "X-CFSE-Token: $TOKEN" "http://127.0.0.1:$PORT/ping" >/dev/null 2>&1; then
  echo "Runner daemon is running on http://127.0.0.1:$PORT (LaunchAgent: $LABEL)"
else
  echo "WARNING: Daemon did not respond yet. Check $LOG_DIR/daemon.err.log" >&2
fi

echo ""
echo "Done!"
echo "Extension ID : $EXT_ID"
echo "LaunchAgent  : $PLIST_PATH"
echo "Token synced : $EXT_TOKEN_FILE"
echo ""
echo "Next steps:"
echo "  1. Open chrome://extensions and click the Reload button on 'CF Side Editor'"
echo "     (or load unpacked: $REPO_DIR/extension)"
echo "  2. Refresh your Codeforces problem tab and click Run — zero Gatekeeper popups!"
