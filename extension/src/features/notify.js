import { formatBytes, formatDuration } from '../ui/dom.js';
import { toggle } from '../ui/settingsDialog.js';

/** "Wrong answer on test 2" becomes a title and the test it failed on. */
export function describeVerdict({ label, timeMs, memoryBytes, solvedIn }, problem) {
  const [, verdict, where] = /^(.*?)(?:\s+on\s+((?:pre)?test\s+\d+))?$/i.exec(label);
  const name = (problem.name || problem.title || '').replace(/^(?:[A-Z]\d*|Ex)\.\s*/, '');
  return {
    title: `${verdict}: ${problem.shownAs || problem.label || `${problem.contestId}${problem.index}`} ${name}`.trim(),
    message: [where && `On ${where}`, Number.isFinite(timeMs) && `${timeMs} ms`, formatBytes(memoryBytes), solvedIn > 0 && `solved in ${formatDuration(solvedIn)}`].filter(Boolean).join(', '),
  };
}

/** Tells about a verdict with a notification of the system, when it comes while the user is somewhere else. */
export function verdictNotifications(panel) {
  let shown = false;
  const isAway = () => document.hidden || !document.hasFocus();
  const back = () => {
    if (!shown || isAway()) return;
    shown = false;
    panel.send({ type: 'cfse:notify-clear' });
  };
  return {
    id: 'notify',
    settings: () => [{ section: 'submit', fields: [toggle('notifyVerdict', 'Notify me about the verdict', 'When you are in another tab or app. A click on the notification brings you back here.')] }],
    start() {
      window.addEventListener('focus', back);
      document.addEventListener('visibilitychange', back);
    },
    async onVerdict(job) {
      if (!panel.settings.notifyVerdict || !isAway()) return;
      shown = true;
      await panel.send({ type: 'cfse:notify', url: job.url, ...describeVerdict(job, panel.problem) });
      // Back while the notification was still on its way
      back();
    },
  };
}
