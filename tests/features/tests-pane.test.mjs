import assert from 'node:assert/strict';
import { test } from 'node:test';
import './helpers.mjs';
import { TestsPane } from '../../extension/src/ui/testsPane.js';

/** The part of the pane that says how a run went. */
function pane() {
  const state = { code: 'vdvxx;', language: 'cpp' };
  const made = Object.assign(Object.create(TestsPane.prototype), {
    panel: { editor: { getValue: () => state.code }, settings: state, setRunning() {}, features: { emit() {} } },
    text: { dataset: {} }, results: new Map(), items: new Map(), tests: [], log: null, runId: 'run', console: { stop() {} }, render() {},
    current: { code: state.code, language: 'cpp' },
  });
  return { made, state, change: (patch) => { Object.assign(state, patch); made.onCodeChange(); return made.text.textContent; } };
}

test('an error of earlier code says so, until the code is the same again', () => {
  const { made, change } = pane();
  made.setLog({ verdict: 'CE', title: 'Compilation error' });
  made.finish('Does not compile', 'CE');
  assert.deepEqual([made.text.textContent, made.text.dataset.verdict], ['Does not compile', 'CE']);
  assert.equal(change({ code: 'int vdvxx;' }), 'Earlier code · Does not compile');
  assert.equal(made.text.dataset.verdict, '');
  assert.equal(change({ code: 'vdvxx;' }), 'Does not compile');
  assert.equal(made.text.dataset.verdict, 'CE');
  assert.equal(change({ language: 'c' }), 'Earlier code · Does not compile');
});

test('nothing is marked without a result, and a change during the run counts once it is over', () => {
  const { made, state, change } = pane();
  made.say('Running…');
  assert.equal(change({ code: 'x' }), 'Running…');
  made.finish('Cancelled');
  assert.equal(made.text.textContent, 'Cancelled');
  Object.assign(made, { runId: 'run', current: { code: 'x', language: 'cpp' } });
  state.code = 'y';
  made.finish('All passed', 'AC', true);
  assert.equal(made.text.textContent, 'Earlier code · All passed');
});
