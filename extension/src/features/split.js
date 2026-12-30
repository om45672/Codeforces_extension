import { toggle } from '../ui/settingsDialog.js';
import { wantsDebugRun } from './debug.js';

/** More tests than this make the list hard to read and the run slow. */
export const MAX_CASES = 60;

const FOLD_MS = 350;
const LABELS = { WA: 'Wrong answer', RE: 'Runtime error', TLE: 'Time limit exceeded', MLE: 'Memory limit exceeded', OLE: 'Output limit exceeded' };
const failed = (result) => Boolean(LABELS[result?.verdict]);

/** Lines without the empty ones at the end, which mean nothing in a sample. */
const linesOf = (text) => {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines;
};

const MANY_CASES = /(?:number of|multiple|several|\bT) (?:independent )?(?:test ?cases|testcases)|\beach (?:of the )?test ?case|набор\S* входных данных|テストケース/i;
const INTERACTIVE = /interactive problem|интерактивн|インタラクティブ/i;
/** Cases with a different number of lines each, or which might have. */
const VARYING_LINES = /\blines?\b[^.]{0,30}\b(?:follow|describe|contain each)|\b(?:next|following|then|each of the)\b[^.]{0,50}\blines\b|\blines,|vdots|⋮|\bline of the next\b/i;

/**
 * The input lines of each test case, or null when that is not certain.
 * `marks` are the numbers Codeforces gives the lines: 0 for the line with t, then 1, 2, … for each case.
 */
export function groupInput(input, { marks = null, statement = '' } = {}) {
  const lines = linesOf(input);
  const count = /^\s*\d{1,6}\s*$/.test(lines[0] || '') ? Number(lines[0]) : 0;
  if (count < 2) return null;

  if (marks && marks.length >= lines.length) {
    const groups = [];
    for (let i = 1; i < lines.length; i++) {
      if (marks[i] !== groups.length && marks[i] !== groups.length + 1) return null;
      if (marks[i] === groups.length + 1) groups.push([]);
      if (!groups.length) return null;
      groups[groups.length - 1].push(lines[i]);
    }
    return marks[0] === 0 && groups.length === count ? groups : null;
  }

  // Without marks, a first line of 3 may as well be the 3 points that follow. Only the statement can tell.
  const rest = lines.slice(1);
  if (!MANY_CASES.test(statement) || rest.length % count !== 0 || rest.some((line) => !line.trim())) return null;
  const size = rest.length / count;
  if (size < 1) return null;
  const groups = Array.from({ length: count }, (_, i) => rest.slice(i * size, (i + 1) * size));
  if (size === 1) return groups;
  return !VARYING_LINES.test(statement) && sameShape(groups) ? groups : null;
}

/** Whether each line has the same number of values in every case, or as many as an earlier line of its case says. */
function sameShape(groups) {
  const values = groups.map((group) => group.map((line) => line.trim().split(/\s+/)));
  return values[0].every((_, row) => {
    const width = values[0][row].length;
    return values.every((group) => group[row].length === width)
      || values.every((group) => group.slice(0, row).flat().includes(String(group[row].length)));
  });
}

const VERDICT_LINE = /^\s*(?:yes|no|possible|impossible)\s*$/i;
const COUNTS = { two: 2, 2: 2, three: 3, 3: 3, four: 4, 4: 4 };

/** The output of each of `count` cases, or null when it is not certain which line belongs to which. */
export function groupOutput(expected, count, statement = '') {
  const lines = linesOf(expected);
  const join = (groups) => groups.map((group) => `${group.join('\n')}\n`);
  if (lines.length < count) return null;
  // A case on its own is always number 1, so "Case #2" would be wrong there.
  if (lines.some((line) => /\bcase\s*#?\s*\d/i.test(line))) return null;

  if (lines.length === count) {
    // Every case prints at least one line, so each prints exactly one, unless some may print nothing at all.
    const maySkip = /\b(?:print|output|display) nothing|(?:do not|don't|not) (?:print|output) any|ничего не (?:выводите|печатайте)|何も出力/i.test(statement);
    const lostLine = /\b(?:empty|blank) line|пуст\S+ строк|空行/i.test(statement) && lines.every((line) => line.trim());
    return maySkip || lostLine ? null : join(lines.map((line) => [line]));
  }

  // YES or NO first, details below it for some.
  if (VERDICT_LINE.test(lines[0]) && lines.filter((line) => VERDICT_LINE.test(line)).length === count) {
    const groups = [];
    for (const line of lines) {
      if (VERDICT_LINE.test(line)) groups.push([]);
      groups[groups.length - 1].push(line);
    }
    return join(groups);
  }

  // The statement asks for the same number of lines in all cases, without exceptions.
  const rules = statement.replace(/\bif (?:there (?:are|is|exists?)\b[^.]*\b)?(?:multiple|several|many|more than one)\b[^.]*\./gi, '');
  const size = COUNTS[/\b(?:print|output)\b[^.]{0,40}\b(two|three|four|[234]) lines\b/i.exec(rules)?.[1].toLowerCase()];
  if (!size || lines.length !== size * count || /\bif\b|\botherwise\b|impossible|-1|−1|\bcases? where\b/i.test(rules)) return null;
  return join(Array.from({ length: count }, (_, i) => lines.slice(i * size, (i + 1) * size)));
}

/**
 * Takes a test with many cases apart. Returns `{ total, known, cases: [{ number, input, expected }] }`, or null when it
 * has only one case or it is not certain where each begins. `known` is false when the expected outputs had to stay empty.
 */
export function splitTest({ input, expected }, { marks, statement = '', inputRules = statement, outputRules = statement } = {}) {
  if (INTERACTIVE.test(statement)) return null;
  const groups = groupInput(input, { marks, statement: inputRules });
  if (!groups) return null;
  const outputs = expected?.trim() ? groupOutput(expected, groups.length, outputRules) : null;
  return {
    total: groups.length,
    known: Boolean(outputs),
    cases: groups.slice(0, MAX_CASES).map((lines, i) => ({ number: i + 1, input: `1\n${lines.join('\n')}\n`, expected: outputs?.[i] ?? '' })),
  };
}

/** Whether `tests` already holds every case of `plan`. */
export const isSplit = (tests, test, plan) => {
  const inputs = new Set(tests.filter((t) => t.splitFrom === test.id).map((t) => t.input));
  return plan.cases.every((c) => inputs.has(c.input));
};

/** `tests` with the cases of each plan right below the test they come from, in place of those of an earlier split. */
export function withCases(tests, plans) {
  const split = new Set(plans.map(({ test }) => test.id));
  return tests.filter((t) => !split.has(t.splitFrom)).flatMap((test) => {
    const plan = plans.find((p) => p.test.id === test.id)?.plan;
    return !plan ? [test] : [test, ...plan.cases.map(({ number, input, expected }) => ({
      id: `${test.id}-case-${number}`, name: `${test.name}, case ${number}`, input, expected, isSample: false, splitFrom: test.id,
    }))];
  });
}

/** What the page knows about a test: its marked lines, if this is a sample nobody has changed, and the rules. */
function readPage(test, doc = document) {
  const text = (selector) => doc.querySelector(selector)?.textContent || '';
  const statement = text('.problem-statement') || text('#task-statement .lang-en') || text('#task-statement');
  const context = {
    statement,
    inputRules: text('.problem-statement .input-specification') || statement,
    outputRules: text('.problem-statement .output-specification') || statement,
  };
  for (const pre of doc.querySelectorAll('.sample-tests .sample-test .input pre')) {
    const marked = [...pre.querySelectorAll('.test-example-line')];
    const lines = marked.map((el) => el.textContent.replace(/\u00a0/g, ' ').replace(/\r/g, ''));
    if (!lines.length || linesOf(lines.join('\n')).join('\n') !== linesOf(test.input).join('\n')) continue;
    const marks = marked.map((el) => Number(/\btest-example-line-(\d+)\b/.exec(el.className)?.[1] ?? NaN));
    return { ...context, marks };
  }
  return context;
}

/** Splits samples with many test cases into one test for each, to see which one fails. */
export function splitSamples(panel) {
  const offered = new Set();
  let splitRun = false; // the current run is the first one with the single cases

  const planFor = (test) => {
    if (!test || test.splitFrom) return null;
    const plan = splitTest(test, readPage(test, panel.doc));
    return plan && !isSplit(panel.tests.tests, test, plan) ? plan : null;
  };

  /** What can be split, or only `test`. */
  const plansFor = (tests) => tests.map((test) => ({ test, plan: planFor(test) })).filter(({ plan }) => plan);
  const samples = () => (panel.tests.console.on ? [] : plansFor(panel.tests.tests.filter((t) => t.isSample)));

  const split = (plans) => {
    const shown = plans.reduce((sum, { plan }) => sum + plan.cases.length, 0);
    const total = plans.reduce((sum, { plan }) => sum + plan.total, 0);
    const what = plans.length > 1 ? `${plans.length} samples` : plans[0].test.name;
    const known = plans.filter(({ plan }) => plan.known).length;
    const doubt = known === plans.length ? '' : known ? '. Some have no expected output: it is not clear which lines are theirs' : '. They have no expected output: it is not clear which lines are theirs';
    for (const { test } of plans) for (const t of panel.tests.tests) if (t.splitFrom === test.id) panel.tests.results.delete(t.id);
    panel.tests.replaceTests(
      withCases(panel.tests.tests, plans),
      `${what} split into ${shown < total ? `the first ${shown} of ${total}` : total} cases${doubt}`
    );
    panel.features.refresh();
  };

  const splitAndRun = (id) => {
    const plans = plansFor([panel.tests.get(id)]);
    if (panel.tests.runId || !plans.length) return;
    split(plans);
    splitRun = true;
    panel.tests.run();
  };

  /** The test a run failed on, and how to split it if that helps. Without expected outputs, a wrong answer stays hidden. */
  const failure = ({ completed, onlyId, tests, results }) => {
    const test = completed && tests.find((t) => (!onlyId || t.id === onlyId) && failed(results.get(t.id)));
    const verdict = test && results.get(test.id).verdict;
    if (!['WA', 'RE', 'TLE'].includes(verdict)) return null;
    const plan = planFor(test);
    return plan && (plan.known || verdict !== 'WA') ? { test, plan } : null;
  };

  /** After a run of everything: shows the case that fails in place of the sample it is from. */
  const pointToCase = ({ tests, results }) => {
    const first = tests.find((t) => failed(results.get(t.id)));
    const cases = first ? tests.filter((t) => t.splitFrom === first.id) : [];
    const failing = cases.find((t) => failed(results.get(t.id)));
    if (failing) {
      const { verdict } = results.get(failing.id);
      // The panel shows the sample right after this.
      setTimeout(() => {
        if (panel.tests.runId || !panel.tests.get(failing.id)) return;
        panel.tests.open.delete(first.id);
        panel.tests.show(failing.id, { scroll: false });
        // The sample folds away above it. Scrolling before that has ended would stop at the wrong place.
        setTimeout(() => panel.tests.items?.get(failing.id)?.querySelector('.cfse-test-head').scrollIntoView({ block: 'nearest', behavior: 'smooth' }), FOLD_MS);
        panel.tests.say(`${LABELS[verdict]} on ${failing.name}`, verdict);
      });
    } else if (splitRun && cases.length && cases.every((t) => results.get(t.id)?.verdict === 'AC')) {
      const { total } = splitTest(first, readPage(first, panel.doc)) || {};
      if (total === cases.length) panel.toast({ title: 'Every case passes on its own', description: 'So one case changes the next. Look for something that is not cleared between cases.', category: 'warning', duration: 9000 });
    }
  };

  return {
    id: 'split',
    /** Whether the cases of a failed run are about to be run one by one. */
    willSplit: (run) => Boolean(panel.settings.autoSplitSamples && failure(run)),
    testsMenu: () => {
      const plans = samples();
      return plans.length ? [{ title: 'Split samples into single cases', icon: 'split', run: () => split(plans) }] : [];
    },
    commands: () => {
      const plans = samples();
      return plans.length ? [{ title: 'Split samples into single cases', icon: 'split', words: 'test cases multitest separate', run: () => split(plans) }] : [];
    },
    settings: () => [{
      section: 'runner',
      fields: [toggle('autoSplitSamples', 'Split a failing sample into its cases', 'When a sample with several test cases fails, each case becomes a test of its own and is run, to show which one fails.')],
    }],
    onRunDone: (run) => {
      if (!run.completed) {
        splitRun = false;
        return;
      }
      if (!run.onlyId) pointToCase(run);
      splitRun = false;
      const found = failure(run);
      if (!found) return;
      const { test, plan } = found;
      if (panel.settings.autoSplitSamples) {
        setTimeout(() => splitAndRun(test.id));
        return;
      }
      // One offer at a time. A crash is better looked at in debug mode, and one with a known line needs no search.
      if (wantsDebugRun(run, panel.settings) || run.results.get(test.id).diagnostics?.length || offered.has(test.id)) return;
      const shown = panel.offer({
        title: `${test.name} holds ${plan.total} test cases`,
        description: 'Run each on its own to see which one fails.',
        action: { label: 'Split it', run: () => splitAndRun(test.id) },
      });
      if (shown) offered.add(test.id);
    },
  };
}
