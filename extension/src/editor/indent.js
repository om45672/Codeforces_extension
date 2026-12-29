import { CM } from '../vendor/codemirror.js';

/**
 * Where a line begins in C++, C and Java. CodeMirror goes by the syntax tree of the whole file, and while code is being
 * written that tree is often broken: one brace too many or a quote that is not closed yet, and every new line further down
 * starts at the far left. This goes by the lines next to the caret. The tree is only asked where it can do no harm.
 */

const CLOSES = { ')': '(', ']': '[', '}': '{' };
const LABEL = /^\s*(?:case\b.*|default|public|private|protected)\s*:$/;
const CONTROL = /^\s*(?:\}\s*)?(?:else\b\s*)?(?:(?:if|for|while|switch)\b.*\)|do|else)$/;

/** The code with comments, texts and preprocessor lines blanked out, everything at its old place. */
export function codeOnly(text) {
  const blank = (part) => part.replace(/[^\n]/g, ' ');
  const rules = /(^[ \t]*#(?:\\\r?\n|[^\n])*|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$(?![\s\S])))|\bR"([^()\\\s]{0,16})\([\s\S]*?(?:\)\2"|$(?![\s\S]))|"(?:\\[\s\S]|[^"\\\n])*"?|\b\d[\w.]*(?:'\w+)+|'(?:\\[\s\S]|[^'\\\n])*'?/gm;
  return text.replace(rules, (all, nothing) => (nothing === undefined ? all.replace(/[^\n]/g, '_') : blank(nothing)));
}

/** Pairs of brackets as `{ kind, from, to }`. `to` is Infinity while one is open. A bracket that fits nowhere is passed over. */
function bracketPairs(code) {
  const pairs = [];
  const open = [];
  for (const { 0: char, index } of code.matchAll(/[()[\]{}]/g)) {
    const kind = CLOSES[char];
    if (!kind) {
      open.push({ kind: char, from: index, to: Infinity });
      pairs.push(open.at(-1));
      continue;
    }
    const at = open.findLastIndex((pair) => pair.kind === kind);
    // A round or square bracket does not reach out of its block.
    if (at === -1 || (kind !== '{' && open.slice(at).some((pair) => pair.kind === '{'))) continue;
    open[at].to = index;
    open.length = at;
  }
  return pairs;
}

let last = { doc: null };
function read(doc) {
  if (last.doc !== doc) {
    const code = codeOnly(doc.toString());
    last = { doc, code, pairs: bracketPairs(code) };
  }
  return last;
}

/** The column in which the line at `pos` should begin. `fromTree()` is CodeMirror's own answer, or null. */
export function indentAt({ state, pos, unit, after, fromTree }) {
  const { doc } = state;
  const { code, pairs } = read(doc);
  const textOf = (line) => code.slice(line.from, Math.min(line.to, pos)).trimEnd();
  const columns = (line) => {
    let column = 0;
    for (const char of /^\s*/.exec(line.text)[0]) column += char === '\t' ? state.tabSize - (column % state.tabSize) : 1;
    return column;
  };
  /** The last line with code on it, up to `number`. */
  const codeLine = (number) => {
    for (let n = number; n > 0; n -= 1) if (textOf(doc.line(n)).trim()) return doc.line(n);
    return null;
  };
  /** Where the round brackets that end on this line were opened. */
  const opening = (line) => {
    const pair = pairs.find((p) => p.kind !== '{' && p.from < line.from && p.to >= line.from && p.to < Math.min(line.to, pos));
    return pair ? opening(doc.lineAt(pair.from)) : line;
  };
  /** The first line of the statement that ends on this line, with the `if` or `for` without braces it belongs to. */
  const statement = (line) => {
    const first = opening(line);
    const before = first.number > 1 ? codeLine(first.number - 1) : null;
    return before && columns(before) < columns(first) && !/[;{}:]$/.test(textOf(before)) ? statement(before) : first;
  };

  const line = codeLine(doc.lineAt(pos).number);
  if (!line) return 0;
  const text = textOf(line);
  const here = columns(line);
  const block = pairs.findLast((p) => p.kind === '{' && p.from < pos && p.to >= pos);
  const blockIndent = block ? columns(opening(doc.lineAt(block.from))) : 0;

  if (after.startsWith('}')) return blockIndent;
  const open = pairs.findLast((p) => p.from >= line.from && p.from < pos && p.to >= pos);
  if (/^(?:case\b|default\s*:|(?:public|private|protected)\s*:)/.test(after)) return Math.max(fromTree() ?? 0, blockIndent);
  if (open?.kind === '{') return columns(opening(line)) + unit;
  if (open) {
    const aligned = fromTree() ?? 0;
    return aligned >= here ? aligned : here + unit;
  }
  if (LABEL.test(text)) return here + unit;
  if (text.endsWith('}')) return here;
  if (text.endsWith(';')) return columns(statement(line));
  if (after.startsWith('{')) return columns(opening(line));
  if (CONTROL.test(textOf(opening(line))) || CONTROL.test(text)) return columns(opening(line)) + unit;
  return Math.max(fromTree() ?? 0, here);
}

const BRACES = new Set(['cpp', 'c', 'java']);
let asking = false;

/** The rules above for Enter, for closing braces that are typed, and for indenting a selection. */
export function indentation(language) {
  if (!BRACES.has(language)) return [];
  return CM.indentService.of((context, pos) => {
    if (asking) return undefined; // CodeMirror goes on to the tree
    const { state } = context;
    const line = state.doc.lineAt(pos);
    // The caret is inside a comment, where the text goes on as it is.
    if (/^Block/.test(CM.syntaxTree(state).resolveInner(pos, -1).name)) return undefined;
    return indentAt({
      state,
      pos,
      unit: context.unit,
      after: context.options.simulateDoubleBreak ? '' : line.text.slice(pos - line.from).trim(),
      fromTree: () => {
        asking = true;
        try {
          return CM.getIndentation(context, pos);
        } finally {
          asking = false;
        }
      },
    });
  });
}
