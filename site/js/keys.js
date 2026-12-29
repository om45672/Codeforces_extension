/** Shortcuts are written down as on a Mac. The rules are those of the extension, in extension/src/state/platform.js, and a test compares both. */
const SPECIAL = { '⇧⌘E': '⌥⇧E', '⌘G': 'F3', '⇧⌘G': '⇧F3', '⌥⌘F': '⌃H', '⌃⌘→': '⇧⌥→', '⌃⌘←': '⇧⌥←' };
/** What is printed on the keys of other computers. */
export const PC = { '⌃': 'Ctrl', '⌥': 'Alt', '⇧': 'Shift', '⌘': 'Win', '↵': 'Enter', '⌫': 'Back', '⇥': 'Tab', '⇪': 'Caps' };

/** The keys to press elsewhere: "⌘⇧L" becomes "⌃⇧L". */
export function pcCombo(combo) {
  const [, signs, name] = /^([⌃⌥⇧⌘]*)(.+)$/.exec(combo);
  const has = (sign) => signs.includes(sign);
  return SPECIAL[[...'⌃⌥⇧⌘'].filter(has).join('') + name] || [(has('⌘') || has('⌃')) && '⌃', has('⇧') && '⇧', has('⌥') && '⌥', name].filter(Boolean).join('');
}

export function pcLabel(combo) {
  const [, signs, name] = /^([⌃⌥⇧]*)(.+)$/.exec(pcCombo(combo));
  return [...signs, name].map((k) => PC[k] || k).join('+');
}
