import assert from 'node:assert/strict';
import fs from 'node:fs';
import { beforeEach, test } from 'node:test';
import { tour, tourSteps } from '../../extension/src/features/tour.js';
import { DEFAULT_TEMPLATES } from '../../extension/src/state/defaults.js';
import { isTourDue, loadTemplates } from '../../extension/src/state/storage.js';
import { hasRoom } from '../../extension/src/ui/tour.js';

let kept;
let heard;
beforeEach(() => {
  kept = {};
  heard = [];
  globalThis.document = { hidden: false };
  globalThis.chrome = {
    storage: {
      onChanged: { addListener: (f) => heard.push(f) },
      local: {
        get: (keys, callback) => callback(Object.fromEntries(keys.filter((k) => k in kept).map((k) => [k, structuredClone(kept[k])]))),
        set: (values, callback) => {
          Object.assign(kept, structuredClone(values));
          for (const f of heard) f(Object.fromEntries(Object.entries(values).map(([k, newValue]) => [k, { newValue }])), 'local');
          callback();
        },
      },
    },
  };
});

/** A tab with the panel in it. `shows` collects every tour that was drawn. */
function openTab({ dialog = null, sending = false, isOpen = true } = {}) {
  const shows = [];
  const said = [];
  const panel = {
    isOpen,
    minimized: true,
    runsOn: () => false,
    settings: { language: 'python' },
    site: { name: 'Codeforces' },
    root: { querySelector: () => panel.dialog },
    dialog,
    submission: { sending, state: null },
    tests: { console: { on: false }, tests: [{}, {}] },
    $: () => ({ getAnimations: () => [] }),
    setMinimized: (on) => { panel.minimized = on; },
    toggleOpen: (on) => { panel.isOpen = on; },
    toast: ({ title }) => said.push(title),
  };
  const feature = tour(panel, (_panel, { steps, onEnd }) => {
    const shown = { steps, open: true, close: () => { if (shown.open) { shown.open = false; onEnd(); } } };
    shows.push(shown);
    return shown;
  });
  return { panel, feature, shows, said };
}

const soon = (ms = 20) => new Promise((resolve) => { setTimeout(resolve, ms); });
const about = (state, id) => tourSteps(() => ({ system: 'mac', hostReady: true, siteName: 'AtCoder', interactive: false, tests: 2, ...state })).find((s) => s.id === id).about();

test('a fresh installation gets the tour, once', async () => {
  assert.equal(await isTourDue(), false, 'nothing is due before the first problem page');
  await loadTemplates();
  assert.equal(await isTourDue(), true);
  const { feature, shows, panel } = openTab();
  await feature.start();
  assert.equal(shows.length, 1);
  assert.equal(panel.minimized, false, 'the tests are unfolded, so that there is something to point at');
  assert.equal(shows[0].open, true);
  assert.equal(kept['cfse:tour'], 'done', 'left halfway it does not come again either');
  shows[0].close();
  const later = openTab();
  await later.feature.start();
  assert.equal(later.shows.length, 0);
});

test('whoever already has the extension does not get it with an update', async () => {
  kept['cfse:templates'] = DEFAULT_TEMPLATES;
  await loadTemplates();
  assert.equal(await isTourDue(), false);
  kept['cfse:templates'] = [];
  await loadTemplates();
  assert.equal(await isTourDue(), false, 'deleting every template does not make them new');
  const { feature, shows } = openTab();
  await feature.start();
  assert.equal(shows.length, 0);
});

test('shown in one tab, it does not begin in the others', async () => {
  await loadTemplates();
  const [first, second] = [openTab(), openTab({ dialog: {} })];
  const waiting = second.feature.start();
  await first.feature.start();
  assert.equal(first.shows[0].open, true, 'the news does not close the one that is showing');
  await waiting; // it stops looking although the dialog is still open
  second.panel.dialog = null;
  await soon();
  assert.equal(second.shows.length, 0);
});

test('an editor that is hidden is not opened for it', async () => {
  await loadTemplates();
  const { feature, panel, shows } = openTab({ isOpen: false });
  const started = feature.start();
  await soon(500);
  assert.equal(panel.isOpen, false);
  assert.equal(await isTourDue(), true, 'it was not seen yet');
  panel.isOpen = true;
  await started;
  assert.equal(shows.length, 1);
});

test('it waits for an open dialog, and is not shown while submitting', async () => {
  await loadTemplates();
  const { feature, panel, shows } = openTab({ dialog: {} });
  const started = feature.start();
  await soon(500);
  assert.equal(shows.length, 0);
  panel.dialog = null;
  await started;
  assert.equal(shows.length, 1);

  const busy = openTab({ sending: true });
  await busy.feature.begin();
  assert.equal(busy.shows.length, 0);
  assert.equal(busy.said.length, 1);
});

test('it can be started again, and hiding the editor ends it', async () => {
  kept['cfse:tour'] = 'done';
  const { feature, panel, shows } = openTab({ isOpen: false });
  await feature.begin();
  await feature.begin();
  assert.equal(shows.length, 1, 'one at a time');
  assert.equal(panel.isOpen, true);
  feature.onToggle(false);
  assert.equal(shows[0].open, false);
  await feature.begin();
  assert.equal(shows.length, 2);
  assert.equal(feature.commands().length, 1);
  assert.match(String(feature.settings()[0].body), /data-action="tour"/);
});

test('the steps are few, and say what is true', () => {
  for (const system of ['mac', 'windows', 'linux', 'other']) {
    for (const hostReady of [true, false]) {
      for (const interactive of [true, false]) {
        for (const tests of [0, 2]) {
          const steps = tourSteps(() => ({ system, hostReady, interactive, tests, siteName: 'Codeforces' }));
          assert.ok(steps.length <= 5);
          for (const step of steps) {
            const { title, text } = step.about();
            assert.ok(title.length < 32 && String(text).length > 40, title);
            assert.doesNotMatch(`${title} ${text}`, /\u2014|undefined|false/);
          }
        }
      }
    }
  }
  assert.doesNotMatch(about({}, 'tests').text, /runner|Mac/);
  assert.match(about({ hostReady: false, language: 'Python' }, 'tests').text, /C\+\+ and C run right here\. Python needs the local runner/);
  assert.match(about({ hostReady: false, system: 'other' }, 'tests').text, /needs a computer with macOS, Windows or Linux/);
  assert.match(String(about({}, 'search').text), /⌘K/);
  assert.match(String(about({ system: 'linux' }, 'search').text), /Ctrl\+K/);
  assert.match(String(about({ system: 'windows' }, 'submit').text), /Ctrl\+(?:'|&#39;).*tests.*Ctrl\+Enter/);
  assert.match(String(about({ system: 'other', hostReady: false }, 'submit').text), /^Submit .*Ctrl\+Enter/);
  assert.match(String(about({ system: 'windows' }, 'hide').text), /Alt\+Shift\+E/);
  assert.match(about({ tests: 0 }, 'tests').text, /no samples/);
  assert.match(about({ interactive: true }, 'tests').text, /interactive/);
  assert.match(String(about({}, 'submit').text), /on the tests.*sends it to AtCoder.*above the tests/);
  assert.doesNotMatch(String(about({ interactive: true }, 'submit').text), /tests/);
});

test('the parts exist in the panel', () => {
  const source = fs.readFileSync(new URL('../../extension/src/ui/panel.js', import.meta.url), 'utf8');
  for (const system of ['mac', 'other']) {
    for (const part of tourSteps(() => ({ system })).flatMap((s) => s.parts)) {
      const name = part.match(/^[.#]([\w-]+)$/)?.[1];
      assert.match(source, name ? new RegExp(`(?:class|id)="[^"]*\\b${name}\\b`) : /data-action="close"/, part);
    }
  }
});

test('a part without room beside it gives way to a smaller one', () => {
  assert.equal(hasRoom({ left: 860, top: 48, right: 1432, bottom: 892 }, 1440, 900), true);
  assert.equal(hasRoom({ left: 200, top: 48, right: 632, bottom: 552 }, 640, 560), false);
  assert.equal(hasRoom({ left: 200, top: 48, right: 632, bottom: 86 }, 640, 560), true);
});

test('the demo on the website does not begin with it', () => {
  assert.match(fs.readFileSync(new URL('../../site/demo/src/app.js', import.meta.url), 'utf8'), /'cfse:tour': 'done'/);
});
