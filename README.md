# CF Side Editor (macOS)

A custom Chrome extension, built specifically for this Mac, that opens a **resizable side-by-side code editor** by default on every Codeforces and AtCoder problem page — keeping the question clearly visible on the left while giving you an IDE-grade editor, template manager, local test case runner (`g++-16` / `clang++` / `gcc-16` / `python3`), and one-click auto-submit on the right.

## Features

- **Opens by default on Codeforces problem pages** (`problemset`, `contest`, `gym`, `group`, `edu`) **and AtCoder tasks** (`atcoder.jp/contests/*/tasks/*`):
  - Question cleanly reflows on the left (optionally hides Codeforces' right `#sidebar` for extra reading room).
  - Resizable Shadow-DOM editor pane on the right (width & bottom pane height persist automatically).
  - Tests sit beside the code or below it. In a narrow panel they always go below.
  - Collapse to a slim edge tab anytime or toggle with `Cmd+Shift+E`.
- **Four looks, 20 themes** (palette button in the header, Settings → *Appearance*, or the toolbar popup):
  - *Dark*, *Light page, dark editor* (the site keeps its own light design, only the editor is dark), *Light*, and *Original light*.
  - Themes such as Tokyo Night, Catppuccin, GitHub, Dracula, Nord and Gruvbox colour the page, the panel and the code together. Point at one to preview it.
  - Text that a problem colours itself (formulas, `<font>` tags, tinted tables) is lightened or darkened where it would vanish into the background.
- **Help with reading the problem**:
  - Point at a variable in the statement to see its limits and everywhere it is used.
  - Bigger or smaller problem text, and a focus mode that shows only the problem.
- **Command palette** (`Cmd+K`): every action, look, theme, template and snippet, found by typing a few letters.
- **Editor built on CodeMirror 6** (bundled with the extension, nothing is loaded from the network):
  - Syntax highlighting for **C++**, **C**, **Python 3**, and **Java**, coloured bracket pairs, folding, multiple cursors, optional minimap.
  - Suggestions from your snippets, macros, code and the standard library, plus **clangd** if you turn it on. Errors, warnings and unused variables are underlined while you type.
  - Find & Replace, comment toggle, smart indent, auto-closing brackets, font size and ligatures.
- **Library: templates, snippets, headers**:
  - Save the current code as a named template, export/import JSON, and set a **default template per language** (auto-loads on new problems). Edits save themselves.
  - Import your VS Code snippet files, and keep headers such as `debug.h` for local runs.
  - Supports placeholders: `{{CURSOR}}`, `{{PROBLEM_NAME}}`, `{{CONTEST_ID}}`, `{{INDEX}}`, `{{URL}}`, `{{DATE}}`, `{{TIME_LIMIT}}`, `{{MEMORY_LIMIT}}`.
  - Syncs templates to `~/.cf-side-editor/templates.json` when the local runner is connected.
- **Local Test Case Runner (Authenticated Mac Loopback Daemon)**:
  - Automatically scrapes all sample tests from the page (on Codeforces both the multi-line `<div class="test-example-line">` and classic `<br>` formats, on AtCoder both current and old contests).
  - Add, edit, delete, reset, and run individual or all test cases. A strip shows the result of every test at a glance.
  - Displays `AC`, `WA` (with inline character diff), `TLE` (auto-initialized from problem TL, kills process group cleanly), `MLE`, `OLE`, `RE`, and `CE` (with clickable line jump links).
  - Shows runtime (ms), peak RSS memory (via `/usr/bin/time -l`), and separate `stderr` debug output (compiles with `-DLOCAL` by default).
  - Uses your installed compilers directly (`g++-16` with `-std=c++23` by default, switchable to `clang++` or `g++`, plus `gcc-16` and `python3`).
  - Runs as a user `LaunchAgent` on `127.0.0.1:27125` (authenticated with a random 256-bit token + strict `Origin`/`Host` checks) instead of a Chrome child process — so macOS Gatekeeper never blocks your compiled `solution` binary.
- **Auto-Submit + Live Verdict**:
  - Click **Submit** (`Cmd+Enter`) to submit through Codeforces' own logged-in form in a background tab (automatically selects the matching compiler such as `GNU G++23`, closes the helper tab after submit, and polls the live verdict right inside the editor with a clickable submission link).
  - Look at the judge's tests without leaving the page and add the failing one to your own tests.
  - A stopwatch per problem that stops when the solution is accepted.
  - If the site requires login or verification, it pre-fills your code and focuses the submit tab so you can finish it directly.
  - On AtCoder it works the same way through AtCoder's submit form. That form has a Cloudflare check which usually passes by itself. When it does not, the tab comes forward for you to finish, and the verdict still shows up in the editor.
  - If AtCoder has no verdict after 30 seconds, the submission also opens in a new tab.
  - AtCoder shows the result of each test case but not its data, so there are no failing tests to copy from there.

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

3. Open any Codeforces problem (e.g. `https://codeforces.com/problemset/problem/4/A`). The side editor opens automatically! It does the same on AtCoder tasks (e.g. `https://atcoder.jp/contests/abc300/tasks/abc300_a`).

After updating from a version without AtCoder, press the reload button of the extension in `chrome://extensions`.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| `Cmd+'` | Run the tests, or stop them |
| `Cmd+Enter` | Submit |
| `Cmd+K` | Command palette |
| `Cmd+Shift+E` | Show / hide the side editor |
| `Cmd+S` | Save draft (and copy to disk if enabled) |
| `Cmd+F` / `Cmd+Option+F` | Find / replace (`Cmd+G` / `Cmd+Shift+G` for next / previous) |
| `Ctrl+G` | Go to line |
| `Cmd+D` | Select word, then its next occurrence |
| `Cmd+Shift+L` | Edit every occurrence of the word |
| `Cmd+L` | Select line (press again to extend) |
| `Cmd+X` / `Cmd+C` (no selection) | Cut / copy the whole line |
| `Option+Up` / `Option+Down` | Move line(s) up / down |
| `Option+Shift+Up` / `Option+Shift+Down` | Copy line(s) up / down |
| `Cmd+Shift+K` | Delete line(s) |
| `Cmd+Shift+Enter` / `Cmd+Option+Enter` | New line above / below |
| `Cmd+[` / `Cmd+]` | Outdent / indent line(s) |
| `Cmd+/` | Toggle line comment |
| `Option+Shift+A` | Toggle block comment (`/* ... */`) |
| `Cmd+Shift+\` | Jump to the matching bracket |
| `Ctrl+Space` | Suggestions |
| `F8` | Next error or warning |
| `Cmd+=` / `Cmd+-` | Code size |

## Design Credits

The interface is put together from existing open-source work:

- [Basecoat](https://basecoatui.com) (MIT): the [shadcn/ui](https://ui.shadcn.com) components as plain CSS and JavaScript
- [CodeMirror 6](https://codemirror.net) (MIT) with Replit's [indentation markers](https://github.com/replit/codemirror-indentation-markers) and [minimap](https://github.com/replit/codemirror-minimap): the editor
- [tm-themes](https://github.com/shikijs/textmate-grammars-themes) and [Radix Colors](https://www.radix-ui.com/colors) (MIT): colours of well-known VS Code themes
- [Lucide](https://lucide.dev) (ISC): icons
- [Open Props](https://open-props.style) (MIT): easing curves
- [canvas-confetti](https://github.com/catdad/canvas-confetti) (ISC) and [command-score](https://github.com/superhuman/command-score) (MIT)
- [CF Themer](https://github.com/rigvedrajput/cf-themer) (MIT): the way colours inside problems are kept readable

Licence texts are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Everything is vendored as generated files, so building needs no `node_modules`.

## Development & Tests

What differs between the judges is listed in `extension/src/sites.js`: reading a page (`cf/`, `ac/`), compilers, verdicts and page styles. The rest of the panel does not know which site it is on.

```bash
# Rebuild extension/dist/content.js and syntax-check all files
node build.mjs

# Regenerate the vendored icons, themes, components and editor (only when upgrading them)
npm install && npm run vendor

# Run automated unit + native host runner tests
node tests/test-runner.mjs

# Uninstall native messaging host
bash uninstall.sh
```
