import { siteProblem } from '../ocd/protocol.js';
import { loadValue } from '../state/storage.js';
import { toggle } from '../ui/settingsDialog.js';

/** Tells the OCD site about submissions: its own page directly, and from the judges' pages through background/ocd.js. */
export function ocdReports(panel) {
  const known = siteProblem(panel.site, panel.problem);
  let used = panel.hosted;

  const tellPage = ({ id, url }, verdict, label) => panel.page.tell({ type: 'submission', submission: { ...known, submissionId: id, verdict, label, url } });

  return {
    id: 'ocd',
    settings: () => (used ? [{ section: 'submit', fields: [toggle('reportToOcd', 'Send accepted solutions to OCD', 'What you solve here on Codeforces and AtCoder then counts on the OCD site by itself.')] }] : []),
    async start() {
      used ||= Boolean(await loadValue('ocd'));
    },
    onSubmitted(job) {
      if (panel.hosted) tellPage(job, 'pending', 'In queue');
    },
    /** The page of the site reports to its server itself, so what is solved there is not reported twice. */
    async onVerdict(job) {
      if (panel.hosted) {
        tellPage(job, job.verdict, job.label);
        return;
      }
      if (!known || !job.accepted || !job.id || !used || panel.settings.reportToOcd === false) return;
      const report = { platform: known.platform, problem_id: known.problemId, submission_id: job.id, verdict: job.verdict };
      const { completed = 0 } = await panel.send({ type: 'cfse:ocd-solved', report });
      if (completed) panel.toast({ title: completed === 1 ? 'Task done on OCD' : `${completed} tasks done on OCD`, category: 'success' });
    },
  };
}
