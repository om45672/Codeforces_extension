import { codeOf, nameOf } from './runner.js';

/**
 * The judge behind the demo page: the pages the panel fetches from it, and what becomes of a submission. The verdicts
 * are real in the sense that matters: record.mjs ran each program on all of these tests.
 */
const { judge } = RECORDINGS;
export const ORIGIN = 'https://codeforces.com'; // the parser of the extension takes no other. Nothing is ever sent there.
export const CONTEST = `${ORIGIN}/contest/0`;
export const problemUrl = (index) => `${CONTEST}/problem/${index}`;

const PROBLEMS = [
  { index: 'A', name: 'Add Two Numbers', status: 'accepted-problem' },
  { index: 'B', name: 'Even or Odd', status: 'accepted-problem' },
  { index: 'C', name: 'Biggest Number' },
  { index: 'D', name: 'Count the Vowels' },
  { index: 'E', name: 'Guess the Number' },
];
const LABELS = { WA: 'Wrong answer', TLE: 'Time limit exceeded', MLE: 'Memory limit exceeded', RE: 'Runtime error' };
const RATINGS = { C: 800, E: 900 };
const COMPILER = 'GNU G++23 (64 bit)';

const escape = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (content) => `<!DOCTYPE html><html><body>${content}</body></html>`;

export function verdictOf(name) {
  const { verdict, test, timeMs, memoryBytes } = judge.codes[name];
  return { verdict, label: verdict === 'AC' ? 'Accepted' : `${LABELS[verdict]} on test ${test}`, timeMs, memoryBytes };
}

export function createJudge(send) {
  const sent = new Map(); // id -> { name, asked }
  let lastId = 100;
  let timers = [];

  /** The submissions somebody made before the demo starts, for the history. Oldest first: [name of the program, minutes ago]. */
  function earlier(list) {
    return list.map(([name, minutes]) => {
      lastId += 1;
      sent.set(String(lastId), { name, asked: Infinity });
      const { verdict, label } = verdictOf(name);
      return {
        id: `earlier-${lastId}`, at: Date.now() - minutes * 60_000, language: 'cpp', code: codeOf(name),
        submission: { id: String(lastId), url: `${CONTEST}/submission/${lastId}`, verdict, label, accepted: verdict === 'AC' },
      };
    });
  }

  function submit({ code, index }) {
    const name = nameOf(code);
    const say = (ms, event) => timers.push(setTimeout(() => send(event), ms));
    if (index !== 'C' || !judge.codes[name]) {
      say(500, { status: 'error', message: 'This demo has no judge. It has recorded verdicts for its own example only, and this code is not one of them.' });
      return;
    }
    say(60, { status: 'opening', message: 'Opening the submit form…' });
    say(700, { status: 'submitting', message: `Submitting (${COMPILER})…`, chosenCompiler: { value: '1', label: COMPILER } });
    timers.push(setTimeout(() => {
      lastId += 1;
      sent.set(String(lastId), { name, asked: 0 });
      send({ status: 'submitted', submissionId: String(lastId), message: 'Submitted! Waiting for verdict…' });
    }, 1300));
  }

  /** The list of submissions. Each look at it finds the newest one a little further on. */
  function mine() {
    const rows = [...sent].reverse().map(([id, s]) => {
      const { test, verdict } = judge.codes[s.name];
      const { label, timeMs, memoryBytes } = verdictOf(s.name);
      const last = verdict === 'AC' ? judge.tests.length : test;
      s.asked += 1;
      const done = s.asked > 2;
      const text = done ? label : `Running on test ${s.asked === 1 ? 1 : Math.max(1, last - 1)}`;
      return `<tr data-submission-id="${id}"><td>${id}</td><td></td><td></td><td>C</td><td>${COMPILER}</td><td class="status-verdict-cell">${text}</td>
        <td class="time-consumed-cell">${done ? `${timeMs} ms` : ''}</td><td class="memory-consumed-cell">${done ? `${Math.round(memoryBytes / 1024)} KB` : ''}</td></tr>`;
    });
    return page(`<table class="status-frame-datatable">${rows.join('')}</table>`);
  }

  function submission(id) {
    const { name } = sent.get(id) || {};
    if (!name) return null;
    const { label, timeMs, memoryBytes } = verdictOf(name);
    const file = (kind, text) => `<div class="file ${kind}-view"><div class="text"><pre>${escape(text)}</pre></div></div>`;
    const boxes = judge.codes[name].tests.map((t, i) => `<div class="roundbox"><div class="caption">Test: #${i + 1}, verdict: ${t.verdict === 'AC' ? 'OK' : LABELS[t.verdict].toUpperCase().replaceAll(' ', '_')}</div>
      ${file('input', judge.tests[i].input)}${file('output', t.output)}${file('answer', judge.tests[i].answer)}${file('checker-comment', t.verdict === 'AC' ? 'ok' : t.reason)}</div>`);
    return page(`<table class="status-frame-datatable"><tr data-submission-id="${id}"><td>${id}</td><td class="status-verdict-cell">${label}</td><td>${timeMs} ms</td><td>${Math.round(memoryBytes / 1024)} KB</td></tr></table>
      <pre id="program-source-text">${escape(codeOf(name))}</pre>${boxes.join('')}`);
  }

  const contest = () => page(`<div class="sidebox"><a href="/contest/0">Demo Round</a><span class="contest-state-phase">Finished</span></div>
    <table class="problems">${PROBLEMS.map((p) => `<tr class="${p.status || ''}"><td><a href="/contest/0/problem/${p.index}">${p.index}</a></td><td><a href="/contest/0/problem/${p.index}">${p.name}</a></td></tr>`).join('')}</table>`);

  function blog() {
    const post = document.getElementById('editorial').content.cloneNode(true);
    post.querySelector('#editorial-code').textContent = codeOf('fixed');
    const holder = document.createElement('div');
    holder.append(post);
    return page(holder.innerHTML);
  }

  /** In place of `fetch`, for the extension only. Answers what it knows and never asks anybody. */
  async function fetch(address) {
    const { pathname } = new URL(address, ORIGIN);
    const text = pathname === '/contest/0' ? contest()
      : pathname === '/contest/0/my' ? mine()
        : pathname === '/blog/entry/1' ? blog()
          : /^\/contest\/0\/submission\/\d+$/.test(pathname) ? submission(pathname.split('/').at(-1)) : null;
    await new Promise((resolve) => { setTimeout(resolve, 180); });
    return text === null ? new Response('', { status: 404 }) : new Response(text, { headers: { 'Content-Type': 'text/html' } });
  }

  return {
    earlier,
    submit,
    fetch,
    rating: ({ index }) => ({ ok: true, found: RATINGS[index] ? { rating: RATINGS[index], tags: [] } : null }),
    stop: () => { timers.forEach(clearTimeout); timers = []; },
  };
}
