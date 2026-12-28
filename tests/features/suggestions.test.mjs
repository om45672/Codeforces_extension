import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CodeEditor } from '../../extension/src/editor/codeEditor.js';

const snippets = ['cht', 'dsu'].map((label) => ({ label, matchText: label, source: 'vscode', kind: 'snip', snippetBody: label }));

/** What the list offers at the end of `code`. `askedAt` is where Ctrl+Space was pressed. */
function offered(code, { explicit = true, askedAt, autoSuggest = true } = {}) {
  const editor = { options: { language: 'cpp', autoSuggest }, snippets, askedAt, requestRemote() {}, toOption: (item) => item.label };
  const context = { state: { doc: code }, pos: code.length, explicit };
  return CodeEditor.prototype.complete.call(editor, context)?.options || [];
}

test('nothing is offered after a semicolon or on a new line, also when clangd had reopened the list', () => {
  for (const code of ['vi b;', 'vi b;\n', 'vi ', 'vi b']) assert.deepEqual(offered(code), [], JSON.stringify(code));
  assert.deepEqual(offered('vi b;', { askedAt: 3 }), []);
});

test('typing a name and asking for the list still offer snippets', () => {
  assert.deepEqual(offered('vi b;\nds', { explicit: false }), ['dsu']);
  assert.ok(offered('vi b;', { askedAt: 5 }).includes('cht'));
  assert.ok(offered('d', { askedAt: 0, autoSuggest: false }).includes('dsu'));
  assert.deepEqual(offered('ds', { autoSuggest: false }), []);
  assert.ok(offered('v.', { explicit: false }).length > 0);
});
