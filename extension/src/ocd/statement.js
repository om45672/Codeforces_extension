import { extractPreText } from '../cf/parser.js';

const NOT_FOR_READING = 'script, style, link, .input-output-copier, .btn-copy, .div-btn-copy, .source-code-for-copy';
const ADDRESSES = ['href', 'src'];

function absolute(root, base) {
  for (const name of ADDRESSES) {
    for (const el of root.querySelectorAll(`[${name}]`)) {
      try {
        el.setAttribute(name, new URL(el.getAttribute(name), base).href);
      } catch {
        el.removeAttribute(name);
      }
    }
  }
}

/**
 * The statement of a judge's page for showing it elsewhere: with full addresses, and without what only works or makes sense
 * on that page. Formulas stay as they are written there. It is still the judge's HTML, for the site to clean.
 */
export function statementHtml(doc, url) {
  const task = doc.querySelector('#task-statement');
  const statement = (task ? task.querySelector('.lang-en') || task : doc.querySelector('.problem-statement')).cloneNode(true);
  if (!task) {
    statement.querySelector(':scope > .header')?.remove(); // title and limits go along on their own
    for (const pre of statement.querySelectorAll('.sample-tests pre')) pre.textContent = extractPreText(pre);
  }
  statement.querySelectorAll(NOT_FOR_READING).forEach((el) => el.remove());
  absolute(statement, url);
  return statement.innerHTML.trim();
}
