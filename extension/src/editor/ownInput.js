import { CM } from '../vendor/codemirror.js';

const { EditorView } = CM;

/** How many characters the browser said it is about to insert. It does not know for a replacement, as of a spelling. */
const lengthOf = (e) => (typeof e.data === 'string' ? e.data.length : Infinity);

/**
 * Takes in only what the user types. While the editor has the focus, a script of the page can insert text into it with
 * `document.execCommand`, for example in the instant before ⌘' runs the code as a program on this computer. Unlike typing,
 * dictation, emoji and input methods, that comes without the `beforeinput` event. Text that was not announced is dropped.
 */
export function ownInput() {
  let announced = 0;
  return CM.Prec.highest([
    EditorView.domEventHandlers({
      beforeinput(e) {
        if (e.isTrusted) announced += lengthOf(e);
        return false;
      },
    }),
    EditorView.inputHandler.of((view, from, to, text) => {
      const isOwn = text.length <= announced;
      announced = 0;
      return !isOwn; // true: dealt with, so the editor puts back what it had
    }),
  ]);
}
