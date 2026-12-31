#!/bin/bash
set -euo pipefail

fail() {
  printf '\n%s\n' "$1" >&2
  shift
  [ $# -eq 0 ] || printf '%s\n' "$@" >&2
  exit 1
}

SYSTEM="$(uname -s)"
case "$SYSTEM" in
  Darwin | Linux) ;;
  MINGW* | MSYS* | CYGWIN*)
    fail "On Windows, run install.ps1 instead. In PowerShell, in this folder:" \
      "  powershell -ExecutionPolicy Bypass -File install.ps1"
    ;;
  *)
    fail "The local runner works on Mac, Windows and Linux, so tests cannot run on this computer." \
      "The editor itself works in any Chromium browser: load the 'extension' folder in chrome://extensions."
    ;;
esac
if [ "$(id -u)" -eq 0 ]; then
  fail "Run this without sudo. The runner belongs to your own user account."
fi

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
LABEL="com.cf_side_editor.runner"
SERVER_JS="$REPO_DIR/native-host/server.js"
MANIFEST_JSON="$REPO_DIR/extension/manifest.json"
TOKEN_FILE="$HOME/.cf-side-editor/server-token"
PAIRED_FILE="$HOME/.cf-side-editor/paired"
EXT_TOKEN_FILE="$REPO_DIR/extension/local-token.json"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST_PATH="$PLIST_DIR/$LABEL.plist"
UNIT="cf-side-editor.service"
UNIT_PATH="$HOME/.config/systemd/user/$UNIT"
AUTOSTART_PATH="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/cf-side-editor.desktop"
KEEPALIVE_JS="$REPO_DIR/native-host/keepalive.js"
LOG_DIR="$HOME/.cf-side-editor"
NODE_BIN="${CFSE_NODE:-/opt/homebrew/bin/node}"
MIN_NODE=18
# The extension only talks to 27125. Another port is for the tests.
PORT="${CFSE_PORT:-27125}"

if [ "$SYSTEM" = "Darwin" ]; then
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
fi

# How this Linux installs packages. The names differ between them.
PACKAGES=""
if [ "$SYSTEM" = "Linux" ]; then
  if command -v apt-get >/dev/null 2>&1; then
    PACKAGES="sudo apt install" CXX_PACKAGES="g++ clangd" NODE_PACKAGE="nodejs"
  elif command -v dnf >/dev/null 2>&1; then
    PACKAGES="sudo dnf install" CXX_PACKAGES="gcc-c++ clang-tools-extra" NODE_PACKAGE="nodejs"
  elif command -v pacman >/dev/null 2>&1; then
    PACKAGES="sudo pacman -S" CXX_PACKAGES="gcc clang" NODE_PACKAGE="nodejs"
  elif command -v zypper >/dev/null 2>&1; then
    PACKAGES="sudo zypper install" CXX_PACKAGES="gcc-c++ clang-tools" NODE_PACKAGE="nodejs-default"
  fi
fi

if [ ! -x "$NODE_BIN" ]; then
  NODE_BIN="$(command -v node || true)"
  case "$NODE_BIN" in
    "" | /usr/local/* | /opt/homebrew/*) ;;
    # These shortcuts stay when Node is updated, but the folder they lead to does not.
    /usr/* | /snap/* | */.linuxbrew/* | */.nix-profile/* | /run/current-system/*) ;;
    # Version managers put a shortcut in PATH that can disappear, so ask Node itself where it is.
    *) NODE_BIN="$("$NODE_BIN" -p process.execPath 2>/dev/null || true)" ;;
  esac
fi
if [ -z "$NODE_BIN" ] && [ -n "$PACKAGES" ]; then
  fail "Node.js is missing. The local runner needs it." \
    "Install it with: $PACKAGES $NODE_PACKAGE" \
    "or get the LTS version from https://nodejs.org. Then run this again."
elif [ -z "$NODE_BIN" ]; then
  fail "Node.js is missing. The local runner needs it." \
    "Get it from https://nodejs.org (the LTS version), or with Homebrew: brew install node" \
    "Then run this again."
fi
if ! "$NODE_BIN" -e "process.exit(parseInt(process.versions.node, 10) >= $MIN_NODE ? 0 : 1)"; then
  fail "Node.js $("$NODE_BIN" --version) is too old. The local runner needs version $MIN_NODE or newer." \
    "Get the LTS version from https://nodejs.org, then run this again."
fi
if [ ! -f "$KEEPALIVE_JS" ] || [ ! -f "$MANIFEST_JSON" ] || [ ! -f "$SERVER_JS" ]; then
  fail "Some files are missing from $REPO_DIR" "Download CF Side Editor again and run install.sh from the whole folder."
fi

# Only a note: C++ and C run inside the extension. Python and Java come at the end, when the runner has looked for them.
if [ "$SYSTEM" = "Linux" ]; then
  if ! command -v g++ >/dev/null 2>&1 && ! command -v clang++ >/dev/null 2>&1; then
    echo "No C++ compiler found. That is fine, as C++ and C run inside the extension. To use your own, install one:"
    if [ -n "$PACKAGES" ]; then
      echo "  $PACKAGES $CXX_PACKAGES      GCC, and clangd for suggestions while you type"
    else
      echo "  g++ and clangd, with the package manager of your system"
    fi
    echo ""
  fi
elif ! xcode-select -p >/dev/null 2>&1 && ! ls /opt/homebrew/bin/g++-* >/dev/null 2>&1 && ! ls /usr/local/bin/g++-* >/dev/null 2>&1; then
  echo "No C++ compiler found. That is fine, as C++ and C run inside the extension. To use your own, install one:"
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

# The command in an extension from the Chrome Web Store brings its id and its key, as nobody can put a file into its folder
if [ -n "${CFSE_PAIR:-}" ] && ! [[ "$CFSE_PAIR" =~ ^[a-p]{32}:[0-9a-f]{32}$ ]]; then
  fail "The command is not complete. Copy it from CF Side Editor again."
fi

mkdir -p "$HOME/.cf-side-editor/solutions"
# Your solutions and the key of the runner are nobody else's business on a shared computer
chmod 700 "$HOME/.cf-side-editor"

# Generate (or reuse) a 256-bit shared secret token for 127.0.0.1 daemon auth
if [ -f "$TOKEN_FILE" ] && [ -s "$TOKEN_FILE" ]; then
  TOKEN="$(tr -d '[:space:]' < "$TOKEN_FILE")"
else
  TOKEN="$("$NODE_BIN" -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  umask 077
  printf '%s\n' "$TOKEN" > "$TOKEN_FILE"
fi
chmod 600 "$TOKEN_FILE"

umask 077
printf '{\n  "token": "%s"\n}\n' "$TOKEN" > "$EXT_TOKEN_FILE"
chmod 600 "$EXT_TOKEN_FILE"

# One line for each browser that was connected. Only the last ones stay: removing the extension leaves its line behind.
if [ -n "${CFSE_PAIR:-}" ]; then
  PAIRED="$( { grep -vxF "${CFSE_PAIR/:/ }" "$PAIRED_FILE" 2>/dev/null || true; } | tail -n 9)"
  printf '%s\n' ${PAIRED:+"$PAIRED"} "${CFSE_PAIR/:/ }" > "$PAIRED_FILE"
  chmod 600 "$PAIRED_FILE"
fi

start_with_launchd() {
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
  # Interactive, because you wait for the compiler: launchd slows down other jobs.
  mkdir -p "$PLIST_DIR"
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
  <key>ProcessType</key>
  <string>Interactive</string>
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
}

# The folders of your PATH where the runner finds something it uses, such as those of nvm, Homebrew or asdf, in your
# order. A service gets only a few system folders otherwise.
service_path() {
  local all="" folder tool
  while IFS= read -r -d ':' folder; do
    case "$folder" in /*) ;; *) continue ;; esac
    case ":$all:" in *":$folder:"*) continue ;; esac
    for tool in node g++ gcc clang++ clangd python3 pypy3 java javac git gh code codium asdf mise pyenv; do
      if [ -f "$folder/$tool" ] && [ -x "$folder/$tool" ]; then
        all="$all:$folder"
        break
      fi
    done
  done <<< "$PATH:"
  for folder in "$HOME/.local/bin" /usr/local/bin /usr/bin /bin /usr/local/sbin /usr/sbin /sbin; do
    case ":$all:" in *":$folder:"*) ;; *) all="$all:$folder" ;; esac
  done
  printf '%s' "${all#:}"
}

# In a unit file, % stands for something else, and quotes and backslashes need a backslash
unit_text() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/%/%%/g'
}

# Exec in a .desktop file is unquoted twice, so each backslash is written twice
exec_text() {
  printf '%s' "$1" | sed -e 's/[\\"`$]/\\&/g' -e 's/\\/\\\\/g' -e 's/%/%%/g'
}

# systemd starts the runner when you sign in, and again when it stops.
start_with_systemd() {
  systemctl --user show-environment >/dev/null 2>&1 || return 1
  mkdir -p "$(dirname "$UNIT_PATH")"
  # The program itself takes a $ as it is, its arguments need two
  # KillMode: only the runner is stopped, which ends the tests it runs. The VS Code it opened for you stays.
  cat > "$UNIT_PATH" << EOF
[Unit]
Description=CF Side Editor, runs your tests
StartLimitIntervalSec=0

[Service]
ExecStart="$(unit_text "$NODE_BIN")" "$(unit_text "$SERVER_JS" | sed 's/\$/$$/g')"
Environment="CFSE_PORT=$(unit_text "$PORT")"
Environment="CFSE_TOKEN_FILE=$(unit_text "$TOKEN_FILE")"
Environment="CFSE_EXT_ID=$(unit_text "$EXT_ID")"
Environment="PATH=$(unit_text "$RUNNER_PATH")"
KillMode=process
Restart=always
RestartSec=2
TimeoutStopSec=5

[Install]
WantedBy=default.target
EOF
  if systemctl --user daemon-reload && systemctl --user --quiet enable --now "$UNIT"; then return 0; fi
  bash "$REPO_DIR/uninstall.sh" --stop
  return 1
}

# Without systemd, the desktop starts keepalive.js when you sign in, and that starts the runner.
start_with_desktop() {
  "$NODE_BIN" -e "
    const [file, CFSE_PORT, CFSE_TOKEN_FILE, CFSE_EXT_ID, PATH] = process.argv.slice(1);
    require('fs').writeFileSync(file, JSON.stringify({ env: { CFSE_PORT, CFSE_TOKEN_FILE, CFSE_EXT_ID, PATH } }, null, 2) + '\n');
  " "$LOG_DIR/keepalive.json" "$PORT" "$TOKEN_FILE" "$EXT_ID" "$RUNNER_PATH"
  mkdir -p "$(dirname "$AUTOSTART_PATH")"
  cat > "$AUTOSTART_PATH" << EOF
[Desktop Entry]
Type=Application
Name=CF Side Editor
Comment=Runs your tests
Exec="$(exec_text "$NODE_BIN")" "$(exec_text "$KEEPALIVE_JS")"
Terminal=false
NoDisplay=true
EOF
  "$NODE_BIN" "$KEEPALIVE_JS" --background
}

if [ "$SYSTEM" = "Darwin" ]; then
  start_with_launchd
  STARTED_BY="LaunchAgent"
  STARTED_NAME="$LABEL"
  STARTED_FILE="$PLIST_PATH"
  LOGS="Check $LOG_DIR/daemon.err.log"
else
  RUNNER_PATH="$(service_path)"
  # Also the other of the two ways, if that was used before
  bash "$REPO_DIR/uninstall.sh" --stop
  if start_with_systemd; then
    STARTED_BY="systemd service"
    STARTED_NAME="$UNIT"
    STARTED_FILE="$UNIT_PATH"
    LOGS="See why with: journalctl --user -u $UNIT"
  else
    start_with_desktop
    STARTED_BY="autostart entry"
    STARTED_NAME="cf-side-editor"
    STARTED_FILE="$AUTOSTART_PATH"
    LOGS="Check $LOG_DIR/daemon.err.log"
  fi
fi

# Verify daemon came up cleanly. The first answer takes a moment, as it looks for compilers.
ping_runner() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS -H "X-CFSE-Token: $TOKEN" "http://127.0.0.1:$PORT/ping" >/dev/null 2>&1
  else
    "$NODE_BIN" -e "
      fetch(process.argv[1], { headers: { 'X-CFSE-Token': process.argv[2] } }).then((res) => process.exit(res.ok ? 0 : 1), () => process.exit(1));
    " "http://127.0.0.1:$PORT/ping" "$TOKEN"
  fi
}
RUNNING=""
for _ in $(seq 1 10); do
  sleep 0.6
  if ping_runner; then
    RUNNING=1
    break
  fi
done
if [ -n "$RUNNING" ]; then
  echo "Runner daemon is running on http://127.0.0.1:$PORT ($STARTED_BY: $STARTED_NAME)"
  "$NODE_BIN" "$REPO_DIR/native-host/missing.js" "$PORT" "$TOKEN_FILE" || true
else
  echo "WARNING: Daemon did not respond yet. $LOGS" >&2
fi

echo ""
echo "Done!"
echo "Extension ID : $EXT_ID"
echo "Started by   : $STARTED_FILE"
echo "Token synced : $EXT_TOKEN_FILE"
if [ "$SYSTEM" = "Linux" ]; then
  # A browser from Flatpak sees none of your folders, one from Snap no hidden ones
  for app in com.google.Chrome org.chromium.Chromium com.brave.Browser com.microsoft.Edge com.vivaldi.Vivaldi; do
    if [ -d "$HOME/.var/app/$app" ]; then
      echo ""
      echo "Your browser $app is from Flatpak and cannot see this folder yet. Let it in, then restart the browser:"
      echo "  flatpak override --user --filesystem=\"$REPO_DIR:ro\" $app"
    fi
  done
  if [ -d "$HOME/snap/chromium" ]; then
    SEEN=""
    case "$REPO_DIR/" in
      */.*) ;;
      "$HOME"/*) SEEN=1 ;;
    esac
    if [ -z "$SEEN" ]; then
      echo ""
      echo "Your Chromium is from Snap and only sees folders in your home folder that are not hidden."
      echo "Move $REPO_DIR to such a place and run install.sh again from there."
    fi
  fi
  if grep -qi microsoft /proc/version 2>/dev/null; then
    echo ""
    echo "This is Linux inside Windows. For a browser on Windows, use the command for Windows instead, in PowerShell:"
    echo "  irm https://om45672.github.io/Codeforces_extension/install.ps1 | iex"
  fi
fi
if [ -z "${CFSE_NO_STEPS:-}" ] && [ -n "${CFSE_PAIR:-}" ]; then
  echo ""
  echo "Your browser is connected. Refresh your problem tab and click Run."
elif [ -z "${CFSE_NO_STEPS:-}" ]; then
  echo ""
  echo "Next steps:"
  echo "  1. Open chrome://extensions and click the Reload button on 'CF Side Editor'"
  echo "     (first time: turn on Developer mode, click Load unpacked and pick $REPO_DIR/extension)"
  echo "  2. Refresh your problem tab and click Run"
fi
