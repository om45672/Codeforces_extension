# The live demo

A made-up problem page with the real panel of `extension/src` on it. Nothing is a mock-up of the panel. What it normally
talks to is replaced: Chrome's storage and messages (`src/chrome.js`), the local runner (`src/runner.js`) and the judge
(`src/judge.js`). Everything stays in memory, and the page makes no request beyond its own files.

There is no compiler here. Every verdict is a recording of the real runner in `recordings/runner.json`. For any other
code, test or setting the panel says that there is no recording. **Say so next to the demo as well.**

## Build and record

```sh
node site/build-demo.mjs    # writes demo.js. Needed after a change in extension/src or here. Uses only Node.
node site/demo/record.mjs   # records again, about 4 minutes. Needed after a change in content/, the samples or the runner.
node --test tests/features/demo.test.mjs
```

`record.mjs` needs macOS, g++ and clangd. It calls the functions of `native-host` in a process with a temporary home
folder: no server, no port, and an installed runner is not touched. It stops if a path of your Mac would be published.

## In a page

```html
<iframe src="demo/index.html?scene=run&theme=nord" title="CF Side Editor, live demo"></iframe>
```

| Parameter | Meaning |
| --- | --- |
| `scene` | A scene to play once loaded. None: the panel waits, ready to use. |
| `theme`, `mode` | The theme's id, and the look: `dark`, `split` (light page, dark editor), `light`, `classic` (original light page). |
| `view` | `full`: page and panel. `panel` or `page`: only that one. Left out: `full` from 720 px on. Below that the panel fills the frame, with a switch to the problem over it. |

Good sizes: 1000 px and wider shows all of it, 720 to 1000 px puts the tests below the code, and 360 px still works. Give it at
least 640 px of height. It never takes the focus from the page around it and never scrolls that page.

## Messages

Both pages need the same origin. To the demo:

```js
frame.contentWindow.postMessage({ cfseDemo: 'run' }, location.origin);
```

| `cfseDemo` | More | What happens |
| --- | --- | --- |
| `run` | `code: 'buggy'` or `'fixed'` | Runs the samples on the code that is there. At first that is the buggy one: Sample 2 fails, with the difference. |
| `fix` | `run: false` to only type | Types the fix and runs again: all pass. |
| `submit` | | Submits the fixed code, up to Accepted. The second time the panel asks first, and the scene goes on. |
| `solve` | `from: 'fix'` or `'submit'` to begin there | `run`, `fix` and `submit` in one, 17 seconds. |
| `stress` | | Random tests find a failing input and shorten it. |
| `debug` | | A crash, then debug mode with the reason and the line. |
| `console` | | An interactive problem, answered by hand. |
| `history`, `insight`, `editorial`, `notes`, `library`, `palette` | | Opens each and shows it. It stays open. |
| `theme` | `id`, `mode` | Chooses them in the panel's own menu. |
| `theme` | `id`, `mode`, `quick: true` | The same at once and without the menu. Does not stop a scene. |
| `theme` | `id` or `null`, `preview: true` | Shows a theme until the next one or `null`. |
| `focus` | `on: false` to end it | Only the problem on the page. |
| `hints` | | Points at variables: limits, and every place they are used. |
| `reset` | | Everything as at the start, except the look. |
| `themes` | | Answers with the list below. |
| `steps` | | From now on tells what to do next to solve the problem, see below. |
| `hello` | | Answers with `ready` again, for a page that listens late. |

A new scene stops the one before, and brings the panel to where it starts by itself, so any order works. A click or a key
of the visitor in the demo stops a scene too. Scenes replace the code in the editor; ⌘Z brings it back.

From the demo:

```js
{ cfseDemo: 'ready', scenes: ['run', …], view: 'full' }     // once it can be used
{ cfseDemo: 'state', scene: 'run', status: 'running', detail: 'Running the samples' }   // detail: a caption, can be ''
{ cfseDemo: 'state', scene: 'run', status: 'done', detail: '…' }
// `done` can have `stopped: true` (the visitor took over) or `failed: true`. A scene stopped by another sends no `done`.
// After `steps`: 'run', 'fix', 'again' (run the fixed code), 'submit', 'done', or 'busy', 'typing', and 'lost' (no recording of this).
{ cfseDemo: 'step', step: 'run' }
{ cfseDemo: 'themes', list: [{ id, name, type: 'dark', swatches: ['#1a1b26', …5] }], looks: [{ id, name, type }] }
```

With `prefers-reduced-motion` there is no pointer, and text appears at once.
