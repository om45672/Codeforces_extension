// Everything the editor adapter needs from CodeMirror 6, bundled once by vendor.mjs.
export { EditorState, EditorSelection, StateEffect, StateField, Compartment, Prec, RangeSetBuilder } from '@codemirror/state';
export {
  EditorView, GutterMarker, ViewPlugin, Decoration, keymap, lineNumbers, gutterLineClass, highlightActiveLine, highlightActiveLineGutter,
  highlightSpecialChars, drawSelection, dropCursor, rectangularSelection, crosshairCursor, hoverTooltip, closeHoverTooltips, placeholder,
} from '@codemirror/view';
export {
  defaultKeymap, history, historyKeymap, undo, redo, deleteLine, indentMore, indentLess, cursorMatchingBracket,
  toggleComment, toggleBlockComment, toggleBlockCommentByLine,
} from '@codemirror/commands';
export {
  syntaxHighlighting, HighlightStyle, bracketMatching, foldGutter, codeFolding, foldKeymap, foldAll, unfoldAll, indentOnInput, indentUnit, indentService,
  getIndentation, syntaxTree,
} from '@codemirror/language';
export {
  search, searchKeymap, SearchQuery, SearchCursor, setSearchQuery, getSearchQuery, openSearchPanel, closeSearchPanel,
  findNext, findPrevious, replaceNext, replaceAll, highlightSelectionMatches, selectNextOccurrence, selectMatches,
} from '@codemirror/search';
export {
  autocompletion, completionKeymap, completionStatus, startCompletion, acceptCompletion, pickedCompletion, snippet, closeBrackets, closeBracketsKeymap,
} from '@codemirror/autocomplete';
export { linter, setDiagnostics, forEachDiagnostic, nextDiagnostic } from '@codemirror/lint';
export { cpp } from '@codemirror/lang-cpp';
export { python } from '@codemirror/lang-python';
export { java } from '@codemirror/lang-java';
export { json } from '@codemirror/lang-json';
export { tags, highlightTree } from '@lezer/highlight';
export { indentationMarkers } from '@replit/codemirror-indentation-markers';
export { showMinimap } from '@replit/codemirror-minimap';
