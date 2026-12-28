import { loadValue, saveValue } from '../state/storage.js';
import { toggle } from '../ui/settingsDialog.js';

const COMPILED = ['cpp', 'c'];
const EXPLAINED = 'debug:explained';

/** Whether debug mode could tell more about how this run ended: a crash of a C or C++ program that ran without it. */
export function wantsDebugRun({ completed, language, onlyId, results }, settings) {
  if (!completed || settings.debugMode || !COMPILED.includes(language)) return false;
  const ran = onlyId ? [results.get(onlyId)] : [...results.values()];
  return ran.some((r) => r?.verdict === 'RE');
}

/** Extra checks compiled into the program. The work is done by native-host/sanitize.js. */
export function debugMode(panel) {
  const available = () => COMPILED.includes(panel.settings.language);
  const set = (on) => panel.update({ debugMode: on });

  const explainOnce = async () => {
    if (await loadValue(EXPLAINED)) return;
    saveValue(EXPLAINED, true);
    panel.toast({
      title: 'Debug mode is on',
      description: 'Programs run slower now, so the time limit is 5 times as long. Memory is not checked.',
      duration: 6000,
    });
  };

  const offer = ({ tests, results, onlyId }) => {
    const crashed = tests.filter((t) => (!onlyId || t.id === onlyId) && results.get(t.id)?.verdict === 'RE');
    // A single case of a sample is quicker to look at than all of it.
    const test = crashed.find((t) => t.splitFrom) || crashed[0];
    if (!test) return;
    panel.offer({
      title: 'Runtime error',
      description: 'Debug mode can tell why, and on which line.',
      category: 'error',
      action: {
        label: 'Run in debug mode',
        run: () => {
          if (panel.tests.runId) return;
          set(true);
          panel.tests.run(panel.tests.get(test.id) ? test.id : null);
        },
      },
    });
  };

  return {
    id: 'debug',
    testsMenu: () => (available() ? [{ title: 'Debug mode', icon: 'bug', checked: panel.settings.debugMode, run: () => set(!panel.settings.debugMode) }] : []),
    commands: () => (available()
      ? [{ title: `${panel.settings.debugMode ? 'Turn off' : 'Turn on'} debug mode`, icon: 'bug', words: 'sanitizer asan ubsan overflow crash runtime error', run: () => set(!panel.settings.debugMode) }]
      : []),
    chips: () => (available() && panel.settings.debugMode
      ? [{ label: 'Debug mode', icon: 'bug', tip: 'Finds wrong indexes, overflows and bad memory use. Slower: 5 times the time limit, memory is not checked.', run: () => panel.settingsDialog.open('runner'), clear: () => set(false) }]
      : []),
    settings: () => [{
      section: 'runner',
      fields: [toggle('debugMode', 'Debug mode for C and C++', 'Finds wrong indexes, integer overflows and bad memory use, with the line. Runs are slower: the time limit is 5 times as long and memory is not checked.')],
    }],
    onSettings: (patch) => { if (patch.debugMode) explainOnce(); },
    onRunDone: (run) => {
      // When the sample is about to be split, the run of its single cases comes first.
      if (wantsDebugRun(run, panel.settings) && !panel.features.get('split')?.willSplit(run)) offer(run);
    },
  };
}
