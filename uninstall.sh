#!/bin/bash
set -euo pipefail

LABEL="com.cf_side_editor.runner"
REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
PLIST_PATH="$HOME/Library/LaunchAgents/$LABEL.plist"
UID_NUM="$(id -u)"

launchctl bootout "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
if [ -f "$PLIST_PATH" ]; then
  rm -f "$PLIST_PATH"
  echo "Removed $PLIST_PATH"
fi

rm -f "$HOME/.cf-side-editor/server-token" "$REPO_DIR/extension/local-token.json"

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

echo "Uninstalled CF Side Editor runner ($LABEL)."
echo "Saved templates/solutions in ~/.cf-side-editor were left intact."
echo ""
echo "To remove the rest: click Remove on 'CF Side Editor' in chrome://extensions, then delete this folder:"
echo "  $REPO_DIR"
