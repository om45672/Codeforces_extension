#!/bin/bash
# Installs or updates CF Side Editor on a Mac or on Linux (on Windows: install.ps1, beside this file):
#
#   curl -fsSL https://om45672.github.io/Codeforces_extension/install.sh | bash
#
# It downloads the latest release to ~/cf-side-editor and sets up the local runner, which compiles and
# tests your code. No sudo. To take it away again: bash ~/cf-side-editor/uninstall.sh
#
# The same command in an extension from the Chrome Web Store has CFSE_PAIR in it, the id and the key of that extension, so
# that the runner lets it in.
#
# Settings, mostly for tests: CFSE_ZIP_URL (another zip), CFSE_DIR (another folder), CFSE_OPEN=0 (open nothing).

# Everything is in functions that the last line starts, so a download that is cut off runs nothing.
cfse_fail() {
  printf '\n%s\n' "$1" >&2
  shift
  [ $# -eq 0 ] || printf '%s\n' "$@" >&2
  exit 1
}

# True for a folder that this script or the zip made.
cfse_is_ours() {
  [ -f "$1/install.sh" ] && [ -f "$1/native-host/server.js" ] && [ -f "$1/extension/dist/content.js" ] &&
    grep -q '"name": "CF Side Editor"' "$1/extension/manifest.json" 2>/dev/null
}

# Puts the old folder back if the new one did not make it, and clears the temporary files.
cfse_cleanup() {
  if [ -n "$CFSE_WORK" ] && [ -d "$CFSE_WORK" ]; then
    if [ -d "$CFSE_WORK/old" ] && [ ! -e "$CFSE_TARGET" ]; then
      mv "$CFSE_WORK/old" "$CFSE_TARGET" || return
    fi
    rm -rf "$CFSE_WORK"
  fi
}

# Shows the extensions page, and the first time the folder to pick there.
cfse_open_on_mac() {
  if [ -z "$1" ]; then open -R "$CFSE_TARGET/extension" || true; fi
  local browser
  for browser in "Google Chrome" "Brave Browser" "Microsoft Edge" "Arc" "Chromium"; do
    if [ -d "/Applications/$browser.app" ] || [ -d "$HOME/Applications/$browser.app" ]; then
      open -a "$browser" "chrome://extensions" || true
      break
    fi
  done
}

# Only the browser: Chromium opens no chrome:// page for another program here, and xdg-open knows none, so typing the
# address is left to you.
cfse_open_on_linux() {
  if [ -z "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] || [ -n "$1" ]; then return 0; fi
  local browser
  for browser in google-chrome google-chrome-stable brave-browser brave microsoft-edge microsoft-edge-stable vivaldi vivaldi-stable chromium chromium-browser; do
    if command -v "$browser" >/dev/null 2>&1; then
      nohup "$browser" >/dev/null 2>&1 </dev/null &
      break
    fi
  done
}

cfse_main() {
  set -euo pipefail
  local site="https://github.com/om45672/Codeforces_extension"
  local url="${CFSE_ZIP_URL:-$site/releases/latest/download/cf-side-editor.zip}"
  CFSE_TARGET="${CFSE_DIR:-$HOME/cf-side-editor}"
  CFSE_WORK=""

  local system
  system="$(uname -s)"
  case "$system" in
    Darwin | Linux) ;;
    MINGW* | MSYS* | CYGWIN*)
      cfse_fail "This command is for Mac and Linux. On Windows, open PowerShell and run:" \
        "  irm https://om45672.github.io/Codeforces_extension/install.ps1 | iex"
      ;;
    *)
      cfse_fail "This command is for Mac and Linux, because the part that runs your tests does not work here." \
        "The editor itself works in any Chromium browser. Download the zip and load it by hand:" \
        "  $url"
      ;;
  esac
  if [ "$(id -u)" -eq 0 ]; then
    cfse_fail "Run this without sudo. Everything goes into your own user account."
  fi
  case "$CFSE_TARGET" in
    /*[!/]) ;;
    *) cfse_fail "CFSE_DIR must be a full path that starts with / and does not end with one." ;;
  esac

  local updating=""
  if [ -L "$CFSE_TARGET" ] || [ -e "$CFSE_TARGET" ]; then
    if [ -L "$CFSE_TARGET" ] || [ ! -d "$CFSE_TARGET" ]; then
      cfse_fail "$CFSE_TARGET already exists and is not a folder, so it was left alone." "Move it away, then run this again."
    elif [ -e "$CFSE_TARGET/.git" ]; then
      cfse_fail "$CFSE_TARGET is a git checkout, so it was left alone." "Update it with git pull, then run install.sh in it."
    elif cfse_is_ours "$CFSE_TARGET"; then
      updating=1
    elif [ -n "$(ls -A "$CFSE_TARGET")" ]; then
      cfse_fail "$CFSE_TARGET already exists and holds something else, so it was left alone." "Move it away, then run this again."
    fi
  fi

  if ! command -v unzip >/dev/null 2>&1; then
    cfse_fail "unzip is missing. Install it with the package manager of your system, for example:" \
      "  sudo apt install unzip" "Then run this again."
  fi

  # Beside the target, so that moving the new folder into place is a rename and cannot stop halfway.
  mkdir -p "$(dirname "$CFSE_TARGET")"
  CFSE_WORK="$(mktemp -d "$(dirname "$CFSE_TARGET")/.cf-side-editor.XXXXXX")"
  trap cfse_cleanup EXIT
  trap 'exit 130' INT TERM HUP

  echo "Downloading CF Side Editor..."
  curl -fL --proto-redir '=https' --retry 2 --connect-timeout 20 --progress-bar -o "$CFSE_WORK/download.zip" "$url" ||
    cfse_fail "The download did not work. Check your connection and try again, or get the zip from:" "  $site/releases/latest"
  unzip -tqq "$CFSE_WORK/download.zip" >/dev/null 2>&1 ||
    cfse_fail "The downloaded file is damaged. Nothing was changed. Please try again."
  unzip -qq "$CFSE_WORK/download.zip" -d "$CFSE_WORK/new"
  local fresh="$CFSE_WORK/new/cf-side-editor"
  cfse_is_ours "$fresh" ||
    cfse_fail "The downloaded file is not CF Side Editor. Nothing was changed."

  if [ -e "$CFSE_TARGET" ]; then
    # The key the extension and the runner share, and anything you put in the folder yourself.
    if [ -f "$CFSE_TARGET/extension/local-token.json" ]; then
      cp -p "$CFSE_TARGET/extension/local-token.json" "$fresh/extension/local-token.json"
    fi
    mv "$CFSE_TARGET" "$CFSE_WORK/old"
  fi
  mv "$fresh" "$CFSE_TARGET"
  if [ -d "$CFSE_WORK/old" ]; then
    local item name
    for item in "$CFSE_WORK/old"/* "$CFSE_WORK/old"/.[!.]*; do
      name="$(basename "$item")"
      if [ -e "$item" ] && [ ! -e "$CFSE_TARGET/$name" ]; then mv "$item" "$CFSE_TARGET/$name"; fi
    done
  fi

  echo "Setting up the local runner..."
  local runner=1
  CFSE_NO_STEPS=1 bash "$CFSE_TARGET/install.sh" </dev/null || runner=""

  echo ""
  if [ -n "${CFSE_PAIR:-}" ]; then
    if [ -n "$runner" ]; then echo "Your browser is connected. Go back to it, refresh the problem page and click Run."; fi
  elif [ -n "$updating" ]; then
    echo "CF Side Editor is up to date in $CFSE_TARGET"
    echo ""
    echo "Last step: open chrome://extensions, press the reload button of CF Side Editor, then refresh your problem page."
    echo "Not in the list, or loaded from another folder? Click Load unpacked and pick:"
    echo "  $CFSE_TARGET/extension"
  else
    echo "CF Side Editor is in $CFSE_TARGET"
    echo ""
    echo "Last step, in your browser (Chrome lets nobody do this for you):"
    echo "  1. Open chrome://extensions"
    echo "  2. Turn on Developer mode, top right"
    echo "  3. Click Load unpacked and pick this folder:"
    echo "     $CFSE_TARGET/extension"
    echo "If you loaded CF Side Editor from another folder before, do this too: tests only run from this one."
  fi
  echo ""
  if [ -z "$runner" ]; then
    cfse_fail "The local runner is not set up yet, so tests cannot run. The reason is above." \
      "Fix it and run this command again. Writing and submitting code works without it."
  fi

  if [ "${CFSE_OPEN:-1}" = "0" ] || [ -n "${CFSE_PAIR:-}" ]; then return 0; fi
  if [ "$system" = "Darwin" ]; then cfse_open_on_mac "$updating"; else cfse_open_on_linux "$updating"; fi
}

cfse_main "$@"
