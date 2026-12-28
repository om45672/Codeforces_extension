/** A worker that runs a C++ program on one input. The page ends it when it does not answer. */
import { run, includes } from '../vendor/cpp.js';

const KNOWN = /^(\s*#\s*include\s*)<(?:iostream|bits\/stdc\+\+\.h|algorithm|utility|climits|numeric|cstdint)>/gm;
const small = (name, pick) => (rt, type) => rt.regFunc((r, _this, a, b) => r.val(type, pick(a.v, b.v)), 'global', name, [type, type], type);
/** What contest code takes for granted and the interpreter does not have. */
const contest = {
  load(rt) {
    for (const name of ['iostream', 'cmath', 'cstring', 'cstdio']) rt.include(name);
    for (const type of ['int', 'long', 'long long', 'unsigned int', 'char', 'double'].map((name) => rt.primitiveType(name))) {
      small('max', Math.max)(rt, type);
      small('min', Math.min)(rt, type);
    }
  },
};

/** What went wrong, in the words of the extension. */
function explain(message) {
  const parse = /Parsing Failure:\s*line (\d+) \(column \d+\): ([\s\S]*?)\n/.exec(message);
  if (parse) return { verdict: 'CE', line: Number(parse[1]), reason: 'This does not compile. Look at this line and the end of the one before.' };
  if (/Time limit exceeded/.test(message)) return { verdict: 'TLE', reason: 'It was stopped at the time limit. Does the loop ever end?' };
  const [, line, text = message] = /^(\d+):\d+ ([\s\S]*)/.exec(message) || [];
  const at = line ? { line: Number(line) } : {};
  const bound = /index out of bound (-?\d+) >= (\d+)/.exec(text);
  if (bound) return { ...at, verdict: 'RE', reason: `It reads place ${bound[1]} of an array with ${bound[2]} places, 0 to ${bound[2] - 1}.` };
  if (/negative|out of bound/.test(text)) return { ...at, verdict: 'RE', reason: 'It reads a place outside the array.' };
  if (/(?:Infinity|NaN)/.test(text)) return { ...at, verdict: 'RE', reason: 'It divides by zero.' };
  if (/overflow/.test(text)) return { ...at, verdict: 'RE', reason: 'A number does not fit its type.' };
  const missing = /(?:variable|function|method) (\w+) (?:does not exist|is not defined)/.exec(text);
  if (missing) return { ...at, verdict: 'CE', reason: `There is no ${missing[1]} here.` };
  if (/call stack/.test(text)) return { verdict: 'RE', reason: 'The function calls itself without an end.' };
  if (/ambiguous|no matching/.test(text)) return { ...at, verdict: 'CE', reason: 'These types do not go together here.' };
  if (/Preprocessing Failure/.test(text)) return { verdict: 'CE', reason: 'There is no program here yet, or a line with # is not right.' };
  const type = /type (\w+) is not defined/.exec(text);
  if (type) return { ...at, verdict: 'CE', reason: `This small interpreter does not have ${type[1]}.` };
  if (/cannot find library/.test(text)) return { ...at, verdict: 'CE', reason: 'This small interpreter does not have that header.' };
  return { ...at, verdict: 'CE', reason: text.split('\n')[0].slice(0, 120) };
}

const words = (text) => text.trim().split(/\s+/).join(' ');
const short = (text) => (text.length > 24 ? `${text.slice(0, 24)}…` : text);
const printed = (yours, right) => (yours ? `It printed ${short(yours)}, but the answer is ${right}.` : `It printed nothing. The answer is ${right}.`);

onmessage = ({ data: { id, code, input, expected, limit } }) => {
  const source = code.replace(KNOWN, '$1<contest>').replace(/\b(?:ios(?:_base)?::sync_with_stdio|cin\.tie|cout\.tie)\([^)]*\);/g, '');
  let output = '';
  const from = performance.now();
  let result;
  try {
    const exit = run(source, input, { stdio: { write: (s) => { if (output.length < 4000) output += s; } }, includes: { ...includes, contest }, maxTimeout: limit });
    result = exit ? { verdict: 'RE', reason: `It ended with code ${exit}.` } : null;
  } catch (error) {
    const message = String(error?.message || error);
    // main may end without a return, in C++ as well.
    if (!/must return a value/.test(message)) result = explain(message);
  }
  result ||= words(output) === words(expected) ? { verdict: 'AC' } : { verdict: 'WA', reason: printed(words(output), words(expected)) };
  postMessage({ id, output: output.trim(), ms: Math.max(1, Math.round(performance.now() - from)), ...result });
};
postMessage({ ready: true });
