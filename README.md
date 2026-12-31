# CF Side Editor

A code editor beside every Codeforces and AtCoder problem, for Chrome and other Chromium browsers. The problem stays readable on the left. On the right are an editor made for contests, your templates, the sample tests and a Submit button that shows the verdict as it comes in.

**[Add to Chrome](https://chromewebstore.google.com/detail/cf-side-editor/dklmgompoenpfjhajmccdgnljclmgmno)** · **[See it and try it](https://om45672.github.io/Codeforces_extension/)** · [All releases](https://github.com/om45672/Codeforces_extension/releases)

| Works right away, from Chrome 137 on | With the optional local runner (macOS, Windows, Linux) |
| --- | --- |
| Editor, running C++ and C with the built-in compiler, stress tests, debug mode, the console for interactive problems, templates, snippets, themes, submitting with live verdicts, contest bar, history, notes, editorials, revisiting problems | Python and Java, your own compilers, clangd, headers, VS Code, solutions on GitHub |

Not affiliated with Codeforces or AtCoder.

## Features

- **Opens by default on Codeforces problem pages** (`problemset`, `contest`, `gym`, `group`, `edu`) **and AtCoder tasks** (`atcoder.jp/contests/*/tasks/*`):
  - Question cleanly reflows on the left (optionally hides Codeforces' right `#sidebar` for extra reading room).
  - Resizable Shadow-DOM editor pane on the right (width & bottom pane height persist automatically).
  - Tests sit beside the code or below it. In a narrow panel they always go below.
  - Collapse to a slim edge tab anytime or toggle with `Cmd+Shift+E` (`Alt+Shift+E` on Windows and Linux).
  - A short tour points out the main parts on the first problem page after installing. Start it again from the command palette or Settings → *Appearance*.
- **Four looks, 20 themes** (palette button in the header, Settings → *Appearance*, or the toolbar popup):
  - *Dark*, *Light page, dark editor* (the site keeps its own light design, only the editor is dark), *Light*, and *Original light*.
  - Themes such as Tokyo Night, Catppuccin, GitHub, Dracula, Nord and Gruvbox colour the page, the panel and the code together. Point at one to preview it.
  - Text that a problem colours itself (formulas, `<font>` tags, tinted tables) is lightened or darkened where it would vanish into the background.
- **Help with reading the problem**:
  - Point at a variable in the statement to see its limits and everywhere it is used.
  - Bigger or smaller problem text, and a focus mode that shows only the problem.
- **Command palette** (`Cmd+K` or `Ctrl+K`): every action, look, theme, template and snippet, found by typing a few letters.
- **Editor built on CodeMirror 6** (bundled with the extension, nothing is loaded from the network):
  - Syntax highlighting for **C++**, **C**, **Python 3**, and **Java**, coloured bracket pairs, folding, multiple cursors, optional minimap.
  - Suggestions from your snippets, macros, code and the standard library, plus **clangd** if you turn it on. Errors, warnings and unused variables are underlined while you type.
  - Find & Replace, comment toggle, smart indent, auto-closing brackets, font size and ligatures.
- **Library: templates, snippets, headers**:
  - Save the current code as a named template, export/import JSON, and set a **default template per language** (auto-loads on new problems). Edits save themselves.
  - Import your VS Code snippet files, and keep headers such as `debug.h` for local runs.
  - Supports placeholders: `{{CURSOR}}`, `{{PROBLEM_NAME}}`, `{{CONTEST_ID}}`, `{{INDEX}}`, `{{URL}}`, `{{DATE}}`, `{{TIME_LIMIT}}`, `{{MEMORY_LIMIT}}`.
  - Syncs templates to `~/.cf-side-editor/templates.json` when the local runner is connected.
- **Built-in compiler**, so that tests of C++ and C run with nothing to install:
  - Clang 22, compiled to WebAssembly, is part of the extension. Your code is compiled and run in the browser, and is sent nowhere.
  - `<bits/stdc++.h>`, the ordered set and the rest of **pb_ds** (the original files of GCC), `__gcd`, `_Find_first` and testlib work.
  - Recursion as deep as on the judges: a DFS over a path of 10^6 nodes runs in milliseconds. Endless recursion is reported.
  - After an installation or update the compiler is prepared once in the background, which takes some seconds. From then on C++ usually compiles in under a second, and the same code again starts at once. Programs usually take up to twice as long as outside a browser.
  - `long` and `size_t` have 32 bits here, so use `long long`. AVX instructions and your own headers need the local runner.
- **Local test runner** for macOS, Windows and Linux, which takes over once you install it:
  - Automatically scrapes all sample tests from the page (on Codeforces both the multi-line `<div class="test-example-line">` and classic `<br>` formats, on AtCoder both current and old contests).
  - Add, edit, delete, reset, and run individual or all test cases. A strip shows the result of every test at a glance.
  - Displays `AC`, `WA` (with inline character diff), `TLE` (auto-initialized from problem TL, stops everything the program started), `MLE`, `OLE`, `RE`, and `CE` (with clickable line jump links).
  - Programs get a 256 MB stack, as on the judges, so deep recursion works. Your own compiler flags are added to the usual ones.
  - Shows processor time (ms), peak memory, and separate `stderr` debug output (compiles with `-DLOCAL` by default).
  - Uses the compilers you have: the newest `g++` with `-std=c++23` by default, switchable to `clang++`, plus `gcc` and Python 3.
  - Runs in the background as your own user and listens only on `127.0.0.1:27125`, with a secret key and strict `Origin` and `Host` checks. It is started by a `LaunchAgent` on macOS, a `systemd` user service or an autostart entry on Linux, and an entry under Startup apps on Windows.
- **Auto-Submit + Live Verdict**:
  - Click **Submit** (`Cmd+Enter` or `Ctrl+Enter`) to submit through Codeforces' own logged-in form in a background tab (automatically selects the matching compiler such as `GNU G++23`, closes the helper tab after submit, and polls the live verdict right inside the editor with a clickable submission link).
  - Look at the judge's tests without leaving the page and add the failing one to your own tests.
  - A stopwatch per problem that stops when the solution is accepted.
  - If the site requires login or verification, it pre-fills your code and focuses the submit tab so you can finish it directly.
  - On AtCoder it works the same way through AtCoder's submit form. That form has a Cloudflare check which usually passes by itself. When it does not, the tab comes forward for you to finish, and the verdict still shows up in the editor.
  - If AtCoder has no verdict after 30 seconds, the submission also opens in a new tab.
  - AtCoder shows the result of each test case but not its data, so there are no failing tests to copy from there.

- **Finding bugs** (⋯ over the tests, or the command palette):
  - *Stress test*: write a slow but right solution and a small generator, and your solution runs on random inputs until the answers differ. The failing input is made as short as possible and becomes a test with one click. The generator gets a seed as its first argument and on standard input.
  - *Debug mode*: compiles C and C++ with extra checks and says in plain words what went wrong, and on which line: reading past the end of an array, integer overflow, and so on.
  - *Checker* for problems with several right answers: any letter case, any order, close numbers, or your own in C++ (with `testlib.h`) or Python.
  - *Interactive problems* get a console in place of the tests: run your code, type what it reads, and see what it prints as it goes. Nothing is judged, so whether the output is right is up to you. `Enter` sends a line, `Ctrl+D` ends the input. For any other problem, turn on *Type the input myself*.
  - *Split samples*: one test per case, to see which case fails.
- **During a contest**:
  - The problems of the contest are in a row under the header, with a tick for solved, a dot for tried, and the time left.
  - One short question before a doubtful submission: tests that fail or were not run on this code, or code you already sent. Enter takes the safe way, the shortcut for submitting submits anyway.
  - A notification with the verdict when you are in another tab or app. The system's settings must allow Chrome to send them.
  - `#include "dsu.h"` works on the judge too: files from your headers folder are put into the code you submit. Your editor text stays as it is.
- **Your code**:
  - *History* (⋯ over the code): the code of each submission with its verdict. Compare them with what you have now and bring any of them back.
  - *Open in VS Code* (or Cursor, VSCodium): edit the same solution there and in the page. If both changed, neither version is lost.
  - *Solutions on GitHub* (Settings → *Submitting*, off by default): choose a local git repository and every accepted solution becomes a commit in your name. Pushing waits until the contest is over. A push sends the whole branch, so a repository only for solutions is best.
- **Practice** (light bulb in the header, or the command palette):
  - Rating and tags only when you ask, one tag at a time. On AtCoder the estimate of [AtCoder Problems](https://kenkoooo.com/atcoder/).
  - The editorial one paragraph at a time, with the solution code last behind its own button.
  - Both are closed while a contest runs. When it is not known whether one does, you are asked first.
  - Notes for each problem, with the reason it went wrong.
  - *Revisit*: pick when a problem should come back. Say how it went, and the break gets longer the better you do. *My practice* lists everything due, planned or noted. The toolbar icon shows how many are due, and there is at most one reminder a day.

## With the OCD website

[OCD](https://ocd-repo.vercel.app) is a college site with practice tasks and contests made of Codeforces and AtCoder problems. If you use it:

- **Solve there.** Its problem pages show the statement on the left and this editor on the right, with the same code, tests, history and settings as on the judge's own page. The extension reads the problem with your login and submits as always, when you press Submit. Light or dark follows the site.
- **Solved is solved.** A solution accepted on codeforces.com or atcoder.jp is reported to OCD: platform, problem and number of the submission, never your code. What cannot be sent is tried again for two days. Turn it off in Settings → *Submitting* → *Send accepted solutions to OCD*.
- **Contests stay fair.** While an OCD contest runs, rating, tags and editorial of its problems are closed, also on the judge's own page. The panel does not say where a problem is from.
- **In a contest you stay in its tab.** After you press *Enter contest* on OCD, other tabs and windows of this browser send you back until the contest ends, you finish early or you close its tab. Tabs the extension opens so you can sign in or pass a check stay usable.

Nothing is sent to OCD before you have used it in this browser, and the setting only shows up then. When Codeforces wants to check your browser first, the problem opens in a background tab for a moment. That tab comes forward if the check needs you.

A page of the site can only ask to show a problem, to keep you in a contest and to open a judge's sign-in page. It cannot run or submit code, or read it.

### What the extension may access

| Permission | For |
| --- | --- |
| `codeforces.com`, `atcoder.jp` | Showing the editor, reading problems and verdicts, filling in the submit form |
| `ocd-repo.vercel.app` | The editor on OCD, and reporting accepted solutions there |
| `localhost:3000` | The same for OCD on a developer's own computer. Nothing happens there unless OCD itself is running |
| `kenkoooo.com` | The difficulty of an AtCoder problem, when you ask for it |
| `127.0.0.1:27125` | The local runner |
| Scripting | Filling in the submit page, and reading a problem in a tab after Codeforces' browser check |
| Notifications, alarms | Verdicts while you are elsewhere, the daily reminder, and trying again to report to OCD |
| Storage without a limit | Your code, tests, templates, notes and history |

## Install

### From the Chrome Web Store

**[Add it to Chrome](https://chromewebstore.google.com/detail/cf-side-editor/dklmgompoenpfjhajmccdgnljclmgmno)**, and tests of C++ and C run. It works in Edge, Brave and Arc too, and updates by itself.

Open any problem, such as [Codeforces 4A](https://codeforces.com/problemset/problem/4/A) or [ABC 300 A](https://atcoder.jp/contests/abc300/tasks/abc300_a). The editor opens by itself. Refresh pages that were already open.

For Python, Java, your own compilers, clangd and saving to disk, add the local runner: copy its command from Settings → *Running tests* and run it in a terminal. It has a key in it that connects this browser, so there is nothing to load or reload. Each browser has a command of its own.

### What the local runner needs

It needs [Node.js](https://nodejs.org) 18 or newer and, for C++, a compiler. GCC also has `<bits/stdc++.h>`.

| System | A C++ compiler |
| --- | --- |
| macOS | `xcode-select --install` for Apple's, or `brew install gcc` for GCC |
| Windows 10 and 11 | `winget install BrechtSanders.WinLibs.POSIX.UCRT` for GCC |
| Linux | `sudo apt install g++` on Debian and Ubuntu, `sudo dnf install gcc-c++` on Fedora |

### Without the store: one command

This installs the extension as a folder that you load yourself, together with the local runner.

1. On **macOS** and **Linux**, run this in a terminal:
   ```bash
   curl -fsSL https://om45672.github.io/Codeforces_extension/install.sh | bash
   ```
   On **Windows**, run this in PowerShell:
   ```powershell
   irm https://om45672.github.io/Codeforces_extension/install.ps1 | iex
   ```
   It downloads the latest release to `cf-side-editor` in your home folder, starts the local runner in the background and opens the extensions page. The runner belongs to your own user, so it needs no `sudo` and no administrator. You can read the script first: [install.sh](site/install.sh), [install.ps1](site/install.ps1).
2. In `chrome://extensions`, turn on **Developer mode** (top right), click **Load unpacked** and pick the folder `extension` inside `cf-side-editor`. Chrome lets no installer do this step for you.

### Without the store: the zip

1. Download [cf-side-editor.zip](https://github.com/om45672/Codeforces_extension/releases/latest/download/cf-side-editor.zip), unpack it and put the folder into your home folder, where it can stay. The browser reads the extension from there every time it starts.
2. In `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the folder `extension` inside `cf-side-editor`.

You can add the runner to that folder later:

- macOS and Linux: `bash ~/cf-side-editor/install.sh`. On a Mac, keep the folder out of Desktop, Documents and Downloads: macOS does not let the runner work from there.
- Windows, in PowerShell: `powershell -ExecutionPolicy Bypass -File "$HOME\cf-side-editor\install.ps1"`

### Update

- **Chrome Web Store:** Chrome does it. For a new version of the runner, run its command again.
- **One command:** run the same one again. It replaces `cf-side-editor` and restarts the runner.
- **Zip:** download the new one and replace the folder. With the runner, run the install script in it again.
- **Git checkout:** `git pull`, then `bash install.sh`, or `powershell -ExecutionPolicy Bypass -File install.ps1` on Windows.

Except with the store, press the reload button of the extension in `chrome://extensions` afterwards. Then refresh the problem page.

### Uninstall

1. If you have the runner, stop and remove it: `bash ~/cf-side-editor/uninstall.sh`, or on Windows `powershell -ExecutionPolicy Bypass -File "$HOME\cf-side-editor\uninstall.ps1"`
2. Click **Remove** on CF Side Editor in `chrome://extensions`.
3. Delete `cf-side-editor`, if it is there. Your saved headers and copies of templates and solutions are in `.cf-side-editor` in your home folder. Delete that too if you do not want them.

## Shortcuts

| macOS | Windows, Linux | Action |
| --- | --- | --- |
| `Cmd+'` | `Ctrl+'` | Run the tests, or stop them |
| `Cmd+Enter` | `Ctrl+Enter` | Submit |
| `Cmd+K` | `Ctrl+K` | Command palette |
| `Ctrl+Cmd+Right` / `Ctrl+Cmd+Left` | `Shift+Alt+Right` / `Shift+Alt+Left` | Next / previous problem of the contest |
| `Cmd+Shift+E` | `Alt+Shift+E` | Show / hide the side editor |
| `Cmd+S` | `Ctrl+S` | Save draft (and copy to disk if enabled) |
| `Cmd+F` / `Cmd+Option+F` | `Ctrl+F` / `Ctrl+H` | Find / replace |
| `Cmd+G` / `Cmd+Shift+G` | `F3` / `Shift+F3` | Next / previous match |
| `Ctrl+G` | `Ctrl+G` | Go to line |
| `Cmd+D` | `Ctrl+D` | Select word, then its next occurrence |
| `Cmd+Shift+L` | `Ctrl+Shift+L` | Edit every occurrence of the word |
| `Cmd+L` | `Ctrl+L` | Select line (press again to extend) |
| `Cmd+X` / `Cmd+C` | `Ctrl+X` / `Ctrl+C` | Cut / copy the whole line, with nothing selected |
| `Option+Up` / `Option+Down` | `Alt+Up` / `Alt+Down` | Move line(s) up / down |
| `Option+Shift+Up` / `Option+Shift+Down` | `Shift+Alt+Up` / `Shift+Alt+Down` | Copy line(s) up / down |
| `Cmd+Shift+K` | `Ctrl+Shift+K` | Delete line(s) |
| `Cmd+Shift+Enter` / `Cmd+Option+Enter` | `Ctrl+Shift+Enter` / `Ctrl+Alt+Enter` | New line above / below |
| `Cmd+[` / `Cmd+]` | `Ctrl+[` / `Ctrl+]` | Outdent / indent line(s) |
| `Cmd+/` | `Ctrl+/` | Toggle line comment |
| `Option+Shift+A` | `Shift+Alt+A` | Toggle block comment (`/* ... */`) |
| `Cmd+Shift+\` | `Ctrl+Shift+\` | Jump to the matching bracket |
| `Ctrl+Space` | `Ctrl+Space` | Suggestions |
| `F8` | `F8` | Next error or warning |
| `Cmd+=` / `Cmd+-` | `Ctrl+=` / `Ctrl+-` | Code size |

The next problem has keys of its own on Windows and Linux: the Windows key belongs to the system, `Ctrl+Alt` with the arrows switches workspaces on GNOME, and `Alt` with the arrows goes through the browser's history.

## Design Credits

The interface is put together from existing open-source work:

- [Basecoat](https://basecoatui.com) (MIT): the [shadcn/ui](https://ui.shadcn.com) components as plain CSS and JavaScript
- [driver.js](https://driverjs.com) (MIT): the tour
- [Cult UI](https://cult-ui.com) (MIT): the hand-drawn arrow that points at things
- [CodeMirror 6](https://codemirror.net) (MIT) with Replit's [indentation markers](https://github.com/replit/codemirror-indentation-markers) and [minimap](https://github.com/replit/codemirror-minimap): the editor
- [tm-themes](https://github.com/shikijs/textmate-grammars-themes) and [Radix Colors](https://www.radix-ui.com/colors) (MIT): colours of well-known VS Code themes
- [Lucide](https://lucide.dev) (ISC): icons
- [Open Props](https://open-props.style) (MIT): easing curves
- [canvas-confetti](https://github.com/catdad/canvas-confetti) (ISC) and [command-score](https://github.com/superhuman/command-score) (MIT)
- [CF Themer](https://github.com/rigvedrajput/cf-themer) (MIT): the way colours inside problems are kept readable
- [testlib](https://github.com/MikeMirzayanov/testlib) (MIT): checkers, in `native-host/testlib`

Licence texts are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Everything but the compiler is vendored as generated files, so building needs no `node_modules`.

## Development & Tests

Features live in `extension/src/features/`, one file each. `registry.js` there lists the hooks they can use, `index.js` lists the features, and what they add to the local runner is in `native-host/routes/`.

`extension/src/ocd/` is the part for the OCD website: `bridge.js` runs on all its pages (`dist/ocd.js`), `solve.js` opens a problem (part of `dist/content.js`), and `protocol.js` has the messages, which must match `src/lib/bridge/protocol.ts` in the site's repository. The address of the site is in the manifest only. To try the extension with a site on your computer, make a copy that knows it as well, and load that in a browser profile without the real extension:

```bash
node dev-extension.mjs --site http://localhost:3100 --out ../cfse-dev
```

`extension/engine/` is the built-in compiler: `engine.js` answers the same requests as the local runner, `deepStack.js` rewrites the compiled programs so that recursion can be deep, `wasi.js` is the system they see. `compiler.mjs` downloads Clang and the libraries, each pinned by its checksum. `slim.mjs` makes them small and packs them, and `unpack.js` opens them in the browser, once after each installation or update. `native-host/shared/` is the judging code of both, and `build.mjs` copies it.

What differs between the judges is listed in `extension/src/sites.js`: reading a page (`cf/`, `ac/`), compilers, verdicts and page styles. The rest of the panel does not know which site it is on.

```bash
# Rebuild extension/dist/ and syntax-check all files
node build.mjs

# Put the built-in compiler into extension/engine/llvm/ (15 MB, not in git; it takes a few minutes and needs `xz`). Without it only the local runner runs code.
npm run compiler

# Regenerate the vendored icons, themes, components and editor (only when upgrading them)
npm install && npm run vendor

# Run automated unit + native host runner tests
node tests/test-runner.mjs
node --test "tests/features/*.test.mjs"

# Make release/cf-side-editor.zip, the file people download
npm run package
```

To publish a version, set it in `extension/manifest.json`, `package.json` and `HOST_VERSION` in `native-host/server.js`, commit, then push a tag with the same number:

For the Chrome Web Store, `npm run store` makes `release/cf-side-editor-store.zip`. Release the same version on GitHub first, as the command in the extension installs the runner from there.

```bash
git tag v1.2.0 && git push origin v1.2.0
```

GitHub Actions runs the tests and attaches the zip to a new release. A push to `master` that changes `site/` or `extension/` publishes the website, as its demo is built from the extension.

## Licence

[MIT](LICENSE). The libraries inside keep their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
