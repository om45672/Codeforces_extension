import { parseProblemPage } from './cf/parser.js';
import { fetchCfCompilers, fetchSubmissionDetails, pollCodeforces } from './cf/submitter.js';
import { parseTaskPage } from './ac/parser.js';
import { fetchTaskLanguages, fetchTaskSubmission, pollAtCoder } from './ac/submitter.js';
import { ATCODER_PAGE_CSS } from './ui/atcoderStyles.js';
import { CODEFORCES_PAGE_CSS } from './ui/hostStyles.js';

/**
 * Everything that differs between the judges. The panel only talks to these.
 * `languagePatterns` names the list in LANGUAGES that finds a compiler on the site, and
 * `languageSetting` the setting that remembers the one the user picked. A submission without a verdict
 * after `openIfUnjudgedAfterMs` is opened in a tab, where the site itself keeps it up to date.
 */
export const SITES = [
  {
    id: 'codeforces',
    name: 'Codeforces',
    parse: parseProblemPage,
    fetchCompilers: (problem) => fetchCfCompilers(problem.submitUrl),
    poll: pollCodeforces,
    fetchSubmission: fetchSubmissionDetails,
    languagePatterns: 'cfMatchPatterns',
    languageSetting: 'programTypeByLang',
    pageCss: CODEFORCES_PAGE_CSS,
    readableScope: '#body',
    hiddenTestsNote: 'Codeforces hides the tests of this submission, which it does during contests and in some gyms.',
  },
  {
    id: 'atcoder',
    name: 'AtCoder',
    parse: parseTaskPage,
    fetchCompilers: fetchTaskLanguages,
    poll: pollAtCoder,
    pollDelayMs: 2500,
    openIfUnjudgedAfterMs: 30000,
    fetchSubmission: fetchTaskSubmission,
    languagePatterns: 'acMatchPatterns',
    languageSetting: 'atcoderLanguageByLang',
    pageCss: ATCODER_PAGE_CSS,
    readableScope: '#task-statement',
    hiddenTestsNote: 'AtCoder shows the result of each test case, but not its input or output.',
  },
];

/** The site and the problem of a page, or null when it is not a problem page. */
export function readPage(doc, url) {
  for (const site of SITES) {
    const problem = site.parse(doc, url);
    if (problem) return { site, problem };
  }
  return null;
}
