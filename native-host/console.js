import { StringDecoder } from 'node:string_decoder';
import { endedByTimeLimit, withLimits } from './measure.js';
import { IS_LINUX, IS_MAC, IS_WINDOWS, OWN_GROUP, UTF8_ENV, killTree, startProgram, whyRefused } from './platform.js';
import { detectToolchains, failureOf, helperHere, parseTimeReport, stackBytesOf, whenCancelled } from './runner.js';

/** The user thinks and types meanwhile, so only processor time is limited. This stops endless loops. */
const CPU_LIMIT_S = 30;
/** For a page that went away without a word. */
const IDLE_MS = 30 * 60 * 1000;
/** Many small prints are sent together. */
const BATCH_MS = 25;
const MAX_OUTPUT_BYTES = 1024 * 1024;
/** How long the output may stay open after the end of the program, for something it left behind that nothing here can stop. */
const LEFT_OPEN_MS = 1000;

/** The program that is waiting for input: `{ runId, write(text), end() }`. The server only has one run at a time. */
let session = null;

/** Hands a running program what the user typed. `end` closes its input, like ⌃D in a terminal. */
export function sendInput({ runId, text = '', end = false }) {
  if (!session || session.runId !== runId) return { ok: false, error: 'The program is not running any more.' };
  if (text) session.write(String(text));
  if (end) session.end();
  return { ok: true };
}

/**
 * Runs a compiled program the way a terminal does: it starts without any input, and the user types while it runs.
 * Sends `console_start`, `console_output` with `parts: [{ from: 'out' | 'err', text }]`, and `console_end` with
 * `{ verdict: 'RAN' | 'RE' | 'TLE' | 'OLE', reason, diagnostics, elapsedMs, memoryBytes }`, or `run_cancelled`.
 * Whether the output is right is for the user to say.
 */
export async function runConsole(plan, { runId, emit, controller }) {
  const helper = await helperHere();
  return new Promise((resolve) => {
    // Judges run Python with buffered output. With -u a missing flush would only show up there.
    const args = plan.language === 'python' ? plan.args.filter((arg) => arg !== '-u') : plan.args;
    const byTime = IS_MAC && detectToolchains(false).hasUsrBinTime;
    // On a Mac the program gets a pipe of its own for stderr, as `time` writes its report to the usual one.
    const shell = ['sh', '-c', `ulimit -t ${CPU_LIMIT_S}; exec "$@" 2>&3 3>&-`, 'sh', plan.cmd, ...args];
    const start = IS_MAC
      ? { cmd: byTime ? '/usr/bin/time' : shell[0], args: byTime ? ['-l', ...shell] : shell.slice(1) }
      : withLimits({ helper, dir: plan.dir, cmd: plan.cmd, args, cpuSeconds: CPU_LIMIT_S, stackBytes: IS_LINUX ? stackBytesOf(plan) : 0 });
    let child;
    try {
      child = startProgram(start.cmd, start.args, {
        cwd: plan.dir,
        ...OWN_GROUP,
        stdio: ['pipe', 'pipe', 'pipe', ...(IS_MAC ? ['pipe'] : [])],
        env: { ...process.env, ...UTF8_ENV, ...plan.env },
      });
    } catch (err) {
      emit({ type: 'console_start', runId });
      emit({ type: 'console_end', runId, verdict: 'RE', reason: err.message, diagnostics: [], elapsedMs: null, memoryBytes: null });
      resolve();
      return;
    }

    let stopped = null; // why we ended it ourselves: { verdict, reason }
    const stop = (why = null) => {
      stopped ||= why;
      killTree(child);
    };

    let parts = [];
    let batch = null;
    let bytes = 0;
    let programStderr = '';
    let report = '';
    const flush = () => {
      clearTimeout(batch);
      batch = null;
      if (parts.length) emit({ type: 'console_output', runId, parts });
      parts = [];
    };
    const show = (from, text) => {
      if (!text) return;
      if (parts.at(-1)?.from === from) parts.at(-1).text += text;
      else parts.push({ from, text });
      batch ||= setTimeout(flush, BATCH_MS);
    };
    const listen = (stream, from) => {
      const decoder = new StringDecoder('utf8');
      // Programs on Windows write \r\n for every \n, and the two can come in different pieces.
      let kept = '';
      const clean = (text, last) => {
        if (!IS_WINDOWS) return text;
        const all = kept + text;
        kept = !last && all.endsWith('\r') ? '\r' : '';
        return all.slice(0, all.length - kept.length).replaceAll('\r\n', '\n');
      };
      stream.on('data', (chunk) => {
        if (stopped) return;
        stayAwake();
        bytes += chunk.length;
        const text = clean(decoder.write(chunk), false);
        if (from === 'err') programStderr += text;
        show(from, text);
        if (bytes > MAX_OUTPUT_BYTES) stop({ verdict: 'OLE', reason: 'Stopped: it printed more than 1 MB' });
      });
      stream.on('end', () => show(from, clean(decoder.end(), true)));
    };

    let idle = null;
    const stayAwake = () => {
      clearTimeout(idle);
      idle = setTimeout(() => stop({ verdict: 'TLE', reason: 'Stopped after 30 minutes without any input or output' }), IDLE_MS);
    };
    stayAwake();

    listen(child.stdout, 'out');
    listen(IS_MAC ? child.stdio[3] : child.stderr, 'err');
    if (IS_MAC) child.stderr.on('data', (chunk) => { report += chunk; });
    // Typing to a program that has just ended is nothing to worry about.
    child.stdin.on('error', () => {});

    const own = {
      runId,
      write: (text) => { stayAwake(); if (child.stdin.writable) child.stdin.write(text); },
      end: () => child.stdin.end(),
    };
    const forgetCancel = whenCancelled(controller, () => stop());

    let done = false;
    const finish = (exitCode, signal, startError = '') => {
      if (done) return;
      done = true;
      clearTimeout(idle);
      forgetCancel();
      if (session === own) session = null;
      flush();
      if (controller.cancelled) {
        emit({ type: 'run_cancelled', runId });
        resolve();
        return;
      }
      const used = byTime ? parseTimeReport(report) : start.report?.();
      const { cpuMs, memoryBytes } = used || { cpuMs: null, memoryBytes: null };
      const refused = startError || (exitCode === 127 && !used && whyRefused(programStderr));
      const outOfTime = endedByTimeLimit({ exitCode, signal, cpuMs }, CPU_LIMIT_S * 1000);
      const result = refused ? { verdict: 'RE', reason: refused }
        : stopped || (outOfTime
          ? { verdict: 'TLE', reason: `Stopped after ${CPU_LIMIT_S} seconds of computing` }
          : failureOf({ exitCode, signal, stderr: programStderr, memoryBytes }, { plan }));
      emit({ type: 'console_end', runId, verdict: 'RAN', reason: '', diagnostics: [], ...result, elapsedMs: cpuMs, memoryBytes });
      resolve();
    };
    child.on('error', (err) => finish(-1, null, err.message));
    // What the program started and left behind would keep the pipes open.
    child.on('exit', () => {
      killTree(child);
      setTimeout(() => child.stdio.forEach((stream) => stream?.destroy()), LEFT_OPEN_MS).unref();
    });
    child.on('close', (exitCode, signal) => finish(exitCode, signal));

    if (controller.cancelled) stop();
    session = own;
    emit({ type: 'console_start', runId });
  });
}
