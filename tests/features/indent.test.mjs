import assert from 'node:assert/strict';
import { test } from 'node:test';
import { languageSupport } from '../../extension/src/editor/editorTheme.js';
import { codeOnly, indentation } from '../../extension/src/editor/indent.js';
import { CM } from '../../extension/src/vendor/codemirror.js';

const enter = CM.defaultKeymap.find((b) => b.key === 'Enter').run;
const stateOf = (doc, language = 'cpp') => CM.EditorState.create({
  doc, extensions: [languageSupport(language), indentation(language), CM.EditorState.tabSize.of(4), CM.indentUnit.of('    '), CM.indentOnInput()],
});

/** Presses Enter at `|`. Returns the column of the caret on its new line. */
function columnAfterEnter(text, language) {
  const at = text.indexOf('|');
  let state = stateOf(text.replace('|', ''), language).update({ selection: { anchor: at } }).state;
  enter({ state, dispatch: (tr) => { state = tr.state; } });
  const { head } = state.selection.main;
  return head - state.doc.lineAt(head).from;
}

/** Types a character at `|`. Returns the line it is on. */
function lineAfterTyping(text, char) {
  const at = text.indexOf('|');
  const tr = stateOf(text.replace('|', '')).update({ changes: { from: at, insert: char }, selection: { anchor: at + 1 }, userEvent: 'input.type' });
  return tr.state.doc.lineAt(tr.state.selection.main.head).text;
}

const start = '#include <bits/stdc++.h>\nusing namespace std;\n\n';

test('Enter keeps the place in ordinary code', () => {
  const cases = [
    ['void f() {|\n}', 4],
    ['void f() {\n    int n;|\n}', 4],
    ['void f() {\n    int n;\n    |\n}', 4],
    ['void f() {\n    for (int i = 0; i < n; i++) {|\n    }\n}', 8],
    ['void f() {\n    for (int i = 0; i < n; i++)|\n}', 8],
    ['void f() {\n    for (int i = 0; i < n; i++)\n        a++;|\n}', 4],
    ['void f() {\n    for (int i = 0; i < n; i++)\n        if (i)\n            a++;|\n}', 4],
    ['void f() {\n    if (a) {\n        b++;\n    } else {|\n    }\n}', 8],
    ['void f() {\n    if (a) {\n        b++;\n    }|\n}', 4],
    ['void f() {\n    if (a) b++;\n    else|\n}', 8],
    ['void f() {\n    if (a &&\n        b) {|\n    }\n}', 8],
    ['void f() {\n    int a =\n        5;|\n}', 4],
    ['void f() {\n    cout << a\n         << b;|\n}', 4],
    ['void f() {\n    int a = g(1,|\n}', 14],
    ['void f() {\n    int a = g(1,\n              2);|\n}', 4],
    ['void f() {\n    sort(a.begin(), a.end(), [&](int x, int y) {|\n    });\n}', 8],
    ['void f() {\n    sort(a.begin(), a.end(), [&](int x, int y) {\n        return x < y;\n    });|\n}', 4],
    ['void f() {\n    switch (x) {\n        case 1:|\n    }\n}', 12],
    ['void f() {\n    switch (x) {\n        case 1:\n            y++;\n            break;|\n    }\n}', 12],
    ['struct P {\n    int x;\n};|\n', 0],
    ['int main()\n{|\n}', 4],
    ['void f() {\n    // note|\n}', 4],
    ['void f() {\n    int n; // {|\n}', 4],
    ['void f() {\n    cout << "{(";|\n}', 4],
    ["void f() {\n    char c = '{';|\n}", 4],
    ["void f() {\n    int n = 1'000'000;|\n}", 4],
    ['#define rep(i, n) for (int i = 0; i < n; i++)\nvoid f() {\n    rep(i, n) {|\n    }\n}', 8],
    ['void f() {\n#ifdef LOCAL\n    cerr << n;|\n#endif\n}', 4],
  ];
  for (const [text, column] of cases) assert.equal(columnAfterEnter(start + text), column, text);
});

test('a mistake elsewhere in the file does not send new lines to the far left', () => {
  const code = 'void f() {\n    int n;\n    for (int i = 0; i < n; i++) {\n        n++;|\n    }\n}\n';
  const mistakes = ['void g() {\n    int a; }\n}\n', 'void g() {\n    cout << "abc\n}\n', 'void g() {\n    if (a) {\n}\n', 'void g() {\n    h(1, (2;\n}\n', '}}}\n', 'int a = [;\n', "char c = ';\n"];
  for (const mistake of mistakes) {
    assert.equal(columnAfterEnter(start + mistake + code), 8, mistake);
    assert.equal(columnAfterEnter(start + mistake + code.replace('n++;|', 'n++;').replace('int n;', 'int n;|')), 4, mistake);
  }
  assert.equal(columnAfterEnter(`${start}void f() {\n    int n;\n    cin >> n; }\n    n++;|\n}\n`), 4, 'a brace too many in the same function');
  assert.equal(columnAfterEnter(`${start}void f() {\n    cout << "abc;\n    if (n) {|\n}\n`), 8, 'a quote that is not closed in the same function');
});

test('a closing brace goes under the line that opened it, also in broken code', () => {
  for (const mistake of ['', '}\n', 'char c = \';\n', 'string s = "abc;\n']) {
    assert.equal(lineAfterTyping(`${start}${mistake}void f() {\n    if (a) {\n        b++;\n        |\n}\n`, '}'), '    }', mistake);
    assert.equal(lineAfterTyping(`${start}${mistake}void f() {\n    if (a &&\n        c) {\n        b++;\n        |\n}\n`, '}'), '    }', mistake);
  }
});

test('Java and C follow the same rules, Python its own', () => {
  assert.equal(columnAfterEnter('class A { }}\npublic class Main {\n    void f() {\n        int n = 0;|\n    }\n}\n', 'java'), 8);
  assert.equal(columnAfterEnter('int g() { } }\nint main(void) {\n    int n = 0;|\n}\n', 'c'), 4);
  assert.equal(columnAfterEnter('def f():\n    for i in range(3):|\n', 'python'), 8);
  assert.equal(columnAfterEnter('def g(:\n    x = (\ndef f():\n    n = 0|\n', 'python'), 4);
});

test('comments, texts and preprocessor lines are not code', () => {
  assert.equal(codeOnly('a; // {\nb'), 'a;     \nb');
  assert.equal(codeOnly('/* {\n{ */ b'), '    \n     b');
  assert.equal(codeOnly('#define A { \\\n  {\nb'), `${' '.repeat(13)}\n   \nb`);
  assert.equal(codeOnly('s = "{\\"{"; c = \'{\';'), 's = ______; c = ___;');
  assert.equal(codeOnly('R"x({ " )x" + a'), '___________ + a');
  assert.equal(codeOnly("1'000 {"), '_____ {');
});

test('a long file stays quick', () => {
  const doc = `${start}${'void f() {\n    for (int i = 0; i < 9; i++) {\n        g(i, "x");\n    }\n}\n'.repeat(1000)}`;
  const state = stateOf(doc);
  const line = state.doc.line(4990);
  const begun = performance.now();
  for (let i = 0; i < 20; i += 1) enter({ state: state.update({ changes: { from: line.to, insert: ' ' }, selection: { anchor: line.to } }).state, dispatch() {} });
  assert.ok((performance.now() - begun) / 20 < 50, `${((performance.now() - begun) / 20).toFixed(1)} ms for one Enter`);
});
