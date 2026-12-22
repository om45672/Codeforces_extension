# CF Side Editor (macOS)

A custom Chrome extension with no runtime dependencies, built specifically for this Mac that opens a **resizable side-by-side code editor** by default on every Codeforces problem page — keeping the question clearly visible on the left while giving you an IDE-grade editor, template manager, local test case runner (`g++-16` / `clang++` / `gcc-16` / `python3`), and one-click auto-submit on the right.

## Features

- **Opens by default on Codeforces problem pages** (`problemset`, `contest`, `gym`, `group`, `edu`):
  - Question cleanly reflows on the left (optionally hides Codeforces' right `#sidebar` for extra reading room).
  - Resizable Shadow-DOM editor pane on the right (width & bottom pane height persist automatically).
  - **Matches the Codeforces page to the editor** (dark or light) while the split view is open. Turn it off in Settings → *Match Codeforces page to editor*.
  - Collapse to a slim edge tab anytime or toggle with `Cmd+Shift+E`.
- **Built-in IDE Editor (zero external CDN or npm dependencies)**:
  - Syntax highlighting for **C++**, **C**, **Python 3**, and **Java**.
  - Line numbers, active line highlight, bracket matching, auto-close brackets/quotes, smart auto-indent, `Tab`/`Shift+Tab`, `Cmd+/` comment toggle, `Cmd+F` Find & Replace, undo/redo, dark & light themes, font zoom (`Cmd+=`/`Cmd+-`), and inline compiler error highlights.
- **Custom Templates & Snippets**:
  - Save the current code as a named template, edit/delete/export/import JSON, set a **default template per language** (auto-loads on new problems), or insert snippets at the cursor.
  - Supports placeholders: `{{CURSOR}}`, `{{PROBLEM_NAME}}`, `{{CONTEST_ID}}`, `{{INDEX}}`, `{{URL}}`, `{{DATE}}`, `{{TIME_LIMIT}}`, `{{MEMORY_LIMIT}}`.
  - Syncs templates to `~/.cf-side-editor/templates.json` when the local runner is connected.
- **Local Test Case Runner (Authenticated Mac Loopback Daemon)**:
  - Automatically scrapes all sample tests from the Codeforces page (supports both multi-line `<div class="test-example-line">` and classic `<br>` formats).
  - Add, edit, delete, reset, and run individual or all test cases.
  - Displays `AC`, `WA` (with inline character diff), `TLE` (auto-initialized from problem TL, kills process group cleanly), `MLE`, `OLE`, `RE`, and `CE` (with clickable line jump links).
  - Shows runtime (ms), peak RSS memory (via `/usr/bin/time -l`), and separate `stderr` debug output (compiles with `-DLOCAL` by default).
  - Uses your installed compilers directly (`g++-16` with `-std=c++23` by default, switchable to `clang++` or `g++`, plus `gcc-16` and `python3`).
  - Runs as a user `LaunchAgent` on `127.0.0.1:27125` (authenticated with a random 256-bit token + strict `Origin`/`Host` checks) instead of a Chrome child process — so macOS Gatekeeper never blocks your compiled `solution` binary.
- **Auto-Submit + Live Verdict**:
  - Click **Submit** (`Cmd+Enter`) to submit through Codeforces' own logged-in form in a background tab (automatically selects the matching compiler such as `GNU G++23`, closes the helper tab after submit, and polls the live verdict right inside the editor with a clickable submission link).
  - If Codeforces requires login or verification, it pre-fills your code and focuses the submit tab so you can finish it directly.

## One-Time Setup on This Mac

1. **Install the local Native Messaging runner** (only once):
   ```bash
   bash /Users/apple/Code/C_Cpp_shit/Codeforces_extension/install.sh
   ```
   *(This writes `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.cf_side_editor.runner.json` and detects Chrome/Brave/Chromium/Arc if present.)*

2. **Load the extension in Chrome**:
   - Open `chrome://extensions`
   - Turn on **Developer mode** (top right)
   - Click **Load unpacked** and select:
     `/Users/apple/Code/C_Cpp_shit/Codeforces_extension/extension`

3. Open any Codeforces problem (e.g. `https://codeforces.com/problemset/problem/4/A`). The side editor opens automatically!

## Shortcuts

| Shortcut | Action |
| --- | --- |
| `Cmd+'` | Run local test cases |
| `Cmd+Enter` | Auto-submit to Codeforces |
| `Cmd+S` | Save draft (and copy to disk if enabled) |
| `Option+Shift+Up/Down` | Duplicate line(s) up / down |
| `Option+Up/Down` | Move line(s) up / down |
| `Cmd+Shift+K` | Delete line(s) |
| `Cmd+Shift+Enter` / `Cmd+Option+Enter` | Insert blank line above / below |
| `Cmd+L` | Select line (press again to extend) |
| `Cmd+Shift+L` | Select all occurrences of word & replace all live |
| `Cmd+D` | Select word / next occurrence |
| `Cmd+X` / `Cmd+C` (no selection) | Cut / copy entire line |
| `Cmd+[` / `Cmd+]` | Outdent / indent line(s) |
| `Cmd+/` | Toggle line comment |
| `Option+Shift+A` | Toggle block comment (`/* ... */`) |
| `Cmd+Shift+\` | Jump to matching bracket |
| `Ctrl+G` | Go to line |
| `Cmd+F` (`Cmd+G` / `Cmd+Shift+G`) | Find & Replace (next / prev) |
| `Cmd+=` / `Cmd+-` | Zoom editor font size |
| `Cmd+Shift+E` | Show / hide side editor |

## Design Credits

Icons from [Lucide](https://lucide.dev) (ISC), color scales from [Radix Colors](https://www.radix-ui.com/colors) (MIT), and easing curves from [Open Props](https://open-props.style) (MIT). They are vendored as generated files, so building needs no `node_modules`.

## Development & Tests

```bash
# Rebuild extension/dist/content.js and syntax-check all files
node build.mjs

# Regenerate vendored icons/colors/easings (only when upgrading them)
npm install && npm run vendor

# Run automated unit + native host runner tests
node tests/test-runner.mjs

# Uninstall native messaging host
bash uninstall.sh
```
