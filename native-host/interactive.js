import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { detectToolchains, failureOf, parseTimeReport, whenCancelled } from './runner.js';
import { prepareTool, readVerdict, writeTestFiles } from './testlib/tool.js';

const LOOK_EVERY_MS = 200;
/** Silence after which two sleeping programs count as waiting for each other. macOS checks a new program for about half a second when it first starts. */
const SILENCE_MS = 1200;
const FIRST_SILENCE_MS = 2500;
/** Judges only count processor time. This is how much longer the whole conversation may take, as talking is slower here. */
const WALL_FACTOR = 5;
const WALL_EXTRA_MS = 5000;
/** For the interactor to end after the solution has, and for the solution after a wrong answer. */
const GOODBYE_MS = 5000;
const LAST_WORDS_MS = 500;
const MAX_STDERR_BYTES = 512 * 1024;
const MAX_STDOUT_BYTES = 32 * 1024 * 1024;

const FIRST_MESSAGES = 80;
const LAST_MESSAGES = 160;
const MAX_MESSAGE_CHARS = 1000;

const FLUSH_HINTS = {
  cpp: 'use endl or cout.flush() after every message',
  c: 'call fflush(stdout) after every message',
  python: 'use print(..., flush=True)',
  java: 'call System.out.flush() after every message',
};

/** Who said what, in order. Keeps the beginning and the end of a long conversation. */
export class Transcript {
  constructor() {
    this.first = [];
    this.last = [];
    this.dropped = 0;
    this.current = null;
  }

  add(from, text) {
    if (!text) return;
    if (this.current?.from !== from) {
      this.current = { from, text: '', cut: 0 };
      if (this.first.length < FIRST_MESSAGES) this.first.push(this.current);
      else {
        this.last.push(this.current);
        if (this.last.length > LAST_MESSAGES) {
          this.last.shift();
          this.dropped += 1;
        }
      }
    }
    const room = Math.max(0, MAX_MESSAGE_CHARS - this.current.text.length);
    this.current.text += text.slice(0, room);
    this.current.cut += Math.max(0, text.length - room);
  }

  get lastSpeaker() {
    return this.current?.from || null;
  }

  spoke(from) {
    return [...this.first, ...this.last].some((m) => m.from === from);
  }

  list() {
    const finish = ({ from, text, cut }) => ({ from, text: cut ? `${text}… (${cut} more characters)` : text });
    return [
      ...this.first.map(finish),
      ...(this.dropped ? [{ from: 'cut', text: `${this.dropped} messages left out` }] : []),
      ...this.last.map(finish),
    ];
  }
}

/** `{ busy, cpuMs }` of a process group, or null when the system does not say. */
function look(child) {
  return new Promise((resolve) => {
    execFile('/bin/ps', ['-A', '-o', 'pgid=,stat=,time='], { timeout: 2000 }, (err, stdout = '') => {
      const rows = stdout.split('\n').map((line) => line.trim().split(/\s+/)).filter(([pgid]) => Number(pgid) === child.pid);
      if (err || !rows.length) return resolve(null);
      const ms = (time) => Math.round(time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) * 1000);
      resolve({ busy: rows.some(([, stat]) => !/^[SIZ]/.test(stat)), cpuMs: rows.reduce((sum, [, , time]) => sum + ms(time), 0) });
    });
  });
}

/** Also reaches what a program started and left behind, which would keep the pipes open. */
function killGroup(child) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // nothing left to stop
  }
}

/** Starts a program whose stdin and stdout are pipes to us. `ended` resolves once it is gone and everything it wrote has been read. */
function start(plan, { cwd, args = plan.args, errFile = null }) {
  const [cmd, cmdArgs] = errFile
    ? ['/usr/bin/time', ['-l', 'sh', '-c', 'exec "$@" 2>"$0"', errFile, plan.cmd, ...args]]
    : [plan.cmd, args];
  const child = spawn(cmd, cmdArgs, {
    cwd,
    detached: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8', ...plan.env },
  });
  const stderr = [];
  let size = 0;
  child.stderr.on('data', (chunk) => {
    if (size < MAX_STDERR_BYTES) stderr.push(chunk);
    size += chunk.length;
  });
  // Writing to a program that has ended is normal at the end of a conversation.
  child.stdin.on('error', () => {});
  const ended = new Promise((resolve) => {
    const text = () => Buffer.concat(stderr).subarray(0, MAX_STDERR_BYTES).toString('utf8');
    child.on('error', (err) => resolve({ exitCode: -1, signal: null, stderr: err.message }));
    child.on('close', (exitCode, signal) => resolve({ exitCode, signal, stderr: text() }));
  });
  return { child, ended };
}

/** What two programs that both sleep can tell. Only says what is known: who spoke last, not why the other is silent. */
function silenceReason(transcript, language) {
  const hint = FLUSH_HINTS[language];
  if (!transcript.spoke('solution')) return `Both programs are waiting for each other, and nothing has come from yours yet. If it did print something, it may not be flushing its output: ${hint}.`;
  if (transcript.lastSpeaker === 'interactor') return `Both programs are waiting for each other. The judge spoke last, and no answer has come from your program. It may not be flushing its output: ${hint}. Or it reads more than the judge sends.`;
  return 'Both programs are waiting for each other. Your program spoke last, and the judge has not replied. The interactor may expect more from you, or may not be flushing its own output.';
}

async function converse(plan, tool, test, { dir, timeoutMs, memoryLimitBytes, controller }) {
  const answer = typeof test.expected === 'string' ? test.expected : '';
  const files = writeTestFiles(dir, { input: test.input, output: '', answer });
  const transcript = new Transcript();
  const measured = detectToolchains(false).hasUsrBinTime;
  const errFile = measured ? path.join(dir, 'stderr.txt') : null;
  const startedAt = performance.now();
  const firstStart = !plan.started || !tool.started;
  plan.started = true;
  tool.started = true;

  const judge = start(tool, { cwd: dir, args: [...tool.args, ...files] });
  // Judges run Python with buffered output. With -u a missing flush would only show up there.
  const solution = start(plan, { cwd: plan.dir, errFile, args: plan.language === 'python' ? plan.args.filter((arg) => arg !== '-u') : plan.args });

  let spokenAt = performance.now();
  let endedFirst = null;
  let stopped = null; // why we ended it ourselves: { verdict, reason } or { cancelled }
  let judgeEnded = null;
  let solutionEnded = null;
  let cpuMs = 0;
  let outputBytes = 0;
  const output = [];
  const timers = [];
  let judgeLeft = false; // it went on after the solution had ended
  const stop = (why) => {
    stopped ||= why;
    if (!solutionEnded) killGroup(solution.child);
    if (!judgeEnded) killGroup(judge.child);
  };

  const relay = (from, source, target) => {
    const decoder = new StringDecoder('utf8');
    source.child.stdout.on('data', (chunk) => {
      spokenAt = performance.now();
      transcript.add(from, decoder.write(chunk));
      if (from === 'solution') {
        outputBytes += chunk.length;
        if (outputBytes > MAX_STDOUT_BYTES) {
          stop({ outputLimited: true });
          return;
        }
        output.push(chunk);
      }
      const { stdin } = target.child;
      if (stdin.destroyed || stdin.writableEnded || stdin.write(chunk)) return;
      // The other side reads slowly. Without this pause a flood of output would pile up in memory.
      source.child.stdout.pause();
      const go = () => {
        stdin.off('drain', go);
        stdin.off('close', go);
        source.child.stdout.resume();
      };
      stdin.on('drain', go);
      stdin.on('close', go);
    });
    source.child.stdout.on('end', () => {
      endedFirst ||= from;
      target.child.stdin.end();
    });
  };
  relay('solution', solution, judge);
  relay('interactor', judge, solution);

  const forgetCancel = whenCancelled(controller, () => stop({ cancelled: true }));
  if (controller.cancelled) stop({ cancelled: true });

  solution.ended.then((res) => {
    solutionEnded = res;
    judge.child.stdin.end();
    if (judgeEnded) return;
    timers.push(setTimeout(() => {
      if (judgeEnded) return;
      judgeLeft = true;
      killGroup(judge.child);
    }, GOODBYE_MS));
  });
  judge.ended.then((res) => {
    judgeEnded = res;
    solution.child.stdin.end();
    // After a wrong answer it does not matter any more how the solution ends.
    if (!solutionEnded && res.exitCode !== 0) timers.push(setTimeout(() => { if (!solutionEnded) killGroup(solution.child); }, LAST_WORDS_MS));
  });

  const wallMs = timeoutMs * WALL_FACTOR + WALL_EXTRA_MS;
  let quietBefore = null;
  const watch = async () => {
    if (solutionEnded || stopped) return;
    const [mine, theirs] = await Promise.all([look(solution.child), judgeEnded ? { busy: false, cpuMs: 0 } : look(judge.child)]);
    if (solutionEnded || stopped) return;
    if (mine) cpuMs = mine.cpuMs;
    const now = performance.now();
    if (cpuMs > timeoutMs) return stop({ timedOut: true });
    if (now - startedAt > wallMs) return stop({ timedOut: true, reason: `The conversation did not end within ${Math.round(wallMs / 1000)} seconds` });
    // Asleep twice in a row without any work or word in between: nobody will move any more.
    const quiet = mine && theirs && !mine.busy && !theirs.busy && now - spokenAt > (firstStart ? FIRST_SILENCE_MS : SILENCE_MS)
      ? `${mine.cpuMs} ${theirs.cpuMs} ${spokenAt}` : null;
    if (quiet && quiet === quietBefore) {
      return stop({ timedOut: true, reason: judgeEnded ? 'The judge has finished, but your program is still waiting and does not end' : silenceReason(transcript, plan.language) });
    }
    quietBefore = quiet;
    timers.push(setTimeout(watch, LOOK_EVERY_MS));
  };
  timers.push(setTimeout(watch, LOOK_EVERY_MS));

  const [mine, theirs] = await Promise.all([solution.ended, judge.ended]);
  timers.forEach(clearTimeout);
  forgetCancel();

  const report = errFile ? parseTimeReport(mine.stderr) : { cpuMs: null, memoryBytes: null };
  let stderr = mine.stderr;
  if (errFile) stderr = fs.existsSync(errFile) ? fs.readFileSync(errFile).subarray(0, MAX_STDERR_BYTES).toString('utf8') : '';
  const usedMs = report.cpuMs ?? cpuMs;
  const res = {
    exitCode: mine.exitCode,
    signal: mine.signal,
    stdout: Buffer.concat(output).toString('utf8'),
    stderr,
    elapsedMs: usedMs,
    memoryBytes: report.memoryBytes,
    timedOut: Boolean(stopped?.timedOut) || usedMs > timeoutMs,
    outputLimited: Boolean(stopped?.outputLimited),
    cancelled: Boolean(stopped?.cancelled),
    transcript: transcript.list(),
  };
  const judged = judgeLeft
    ? { ok: false, failed: true, reason: `The interactor did not end within ${GOODBYE_MS / 1000} seconds after your program had, so this says nothing about your program.` }
    : readVerdict(theirs, { part: 'interactor', language: tool.language, answer });
  return { ...res, ...decide({ res, judged, judgeRefused: theirs.exitCode !== 0 || Boolean(theirs.signal), endedFirst, stopped, plan, timeoutMs, memoryLimitBytes }) };
}

/** Whose end decides. A program that fails after the judge has said no only fails because the conversation is over. */
function decide({ res, judged, judgeRefused, endedFirst, stopped, plan, timeoutMs, memoryLimitBytes }) {
  const failure = failureOf(res, { plan, timeoutMs, memoryLimitBytes });
  if (stopped?.reason) return { verdict: 'TLE', reason: stopped.reason, diagnostics: [] };
  if (failure && (stopped || endedFirst === 'solution' || !judgeRefused)) return failure;
  if (judged.failed) return { verdict: 'WARN', failed: true, reason: judged.reason };
  if (judged.ok) return { verdict: 'AC', reason: judged.reason };
  if (endedFirst === 'solution' && /unexpected end of file/i.test(judged.reason)) {
    return { verdict: 'WA', reason: `Your program ended while the judge was still waiting for an answer (${judged.reason})` };
  }
  return { verdict: 'WA', reason: judged.reason };
}

/**
 * Lets a solution talk to an interactor.
 * Takes `request.interactor`, `{ language, code }`, and returns null when there is none, `{ ok: false, error, diagnostics }`
 * when it cannot be used, or `{ ok: true, run }`. `run(plan, test, { timeoutMs, memoryLimitBytes, controller })` resolves to
 * what `runProgram` returns, plus `verdict`, `reason` and `transcript: [{ from: 'solution' | 'interactor' | 'cut', text }]`;
 * 'cut' says what was left out there. With `failed` the interactor broke, and the solution may be right or wrong.
 */
export async function prepareInteractor(interactor, context) {
  if (!interactor) return null;
  const tool = await prepareTool('interactor', interactor, context);
  if (!tool.ok) return tool;
  let count = 0;
  const run = async (plan, test, limits) => {
    count += 1;
    const dir = path.join(context.dir, `talk-${count}`);
    try {
      return await converse(plan, tool.plan, test, { dir, ...limits });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
  return { ok: true, run };
}
