/** The system the browser runs on: 'mac', 'windows', 'linux', or 'other', such as ChromeOS and Android, where the local runner cannot be installed. */
export function systemOf(nav = globalThis.navigator) {
  if (!nav) return 'mac'; // Node 18, for the tests
  const name = `${nav.userAgentData?.platform || ''} ${nav.platform || ''} ${nav.userAgent || ''}`;
  if (/android|cros|chrome ?os|chromium os/i.test(name)) return 'other'; // these also say they are Linux
  if (/mac/i.test(name)) return 'mac';
  if (/\bwin/i.test(name)) return 'windows';
  return /linux/i.test(name) ? 'linux' : 'other';
}

export const SYSTEM = systemOf();
export const ON_MAC = SYSTEM === 'mac';
export const HAS_RUNNER = SYSTEM !== 'other';
/** Said on the other systems, which are never offered a command that cannot work. */
export const NO_RUNNER = 'Running tests needs a computer with macOS, Windows or Linux. You can still write and submit code here.';

/** `pair` is the id and the key of this extension. With it the runner lets in an install that has no folder to put a key into. */
export const installCommand = (system, pair = '') => (system === 'windows'
  ? `${pair && `$env:CFSE_PAIR='${pair}'; `}irm https://om45672.github.io/Codeforces_extension/install.ps1 | iex`
  : `curl -fsSL https://om45672.github.io/Codeforces_extension/install.sh | ${pair && `CFSE_PAIR=${pair} `}bash`);

/** For "in Terminal", "in PowerShell" and "in a terminal". */
export const terminalOf = (system) => ({ mac: 'Terminal', windows: 'PowerShell' })[system] || 'a terminal';
export const TERMINAL = terminalOf(SYSTEM);
/** For "on this Mac". */
export const COMPUTER = ON_MAC ? 'Mac' : 'computer';

/** Where VS Code keeps the user's snippets, and how to get there in the file picker, which hides these folders. */
export const snippetsPlace = (system) => ({
  mac: { folder: '~/Library/Application Support/Code/User/snippets/', hint: 'In the file picker press ⌘⇧G and paste the path.' },
  windows: { folder: '%APPDATA%\\Code\\User\\snippets', hint: 'In the file picker paste the path as the file name.' },
})[system] || { folder: '~/.config/Code/User/snippets', hint: 'In the file picker press Ctrl+L and paste the path.' };

// ---- Keys ----

const KEY_NAMES = { '↵': 'Enter', esc: 'Esc' };
/**
 * Shortcuts that are not simply the Mac's with Ctrl for ⌘. Ctrl+G goes to a line, as on the Mac, so the matches have F3, and Ctrl+H
 * replaces, both as in VS Code. The next problem: the Windows key belongs to the system, Ctrl+Alt with arrows to the workspaces of
 * GNOME and Alt with arrows to the browser's history. Shift+Alt with ← and → is free in all of them.
 */
const PC_KEYS = { '⇧⌘E': 'Alt+Shift+E', '⌘G': 'F3', '⇧⌘G': 'Shift+F3', '⌥⌘F': 'Ctrl+H', '⌃⌘→': 'Shift+Alt+→', '⌃⌘←': 'Shift+Alt+←' };

function pcLabel(combo) {
  const [, signs, name] = /^([⌃⌥⇧⌘]*)(.*)$/.exec(combo);
  const has = (sign) => signs.includes(sign);
  const special = PC_KEYS[[...'⌃⌥⇧⌘'].filter(has).join('') + name];
  return special || [(has('⌘') || has('⌃')) && 'Ctrl', has('⇧') && 'Shift', has('⌥') && 'Alt', KEY_NAMES[name] || name].filter(Boolean).join('+');
}

/** Shortcuts are written down as on a Mac. This is what one is called on this system: "⌘⇧L" is Ctrl+Shift+L elsewhere. Two spaces part several. */
export const keyLabel = (keys, system = SYSTEM) => (system === 'mac' ? keys : keys.split('  ').map(pcLabel).join('  '));

/** ⌘ on a Mac, where Ctrl+K deletes to the end of the line in every text field, and Ctrl elsewhere. */
export const hasMainKey = (e, system = SYSTEM) => (system === 'mac' ? e.metaKey : e.ctrlKey);

/**
 * AltGr types characters such as [ and @, and Windows reports it as Ctrl+Alt. Seen here first, the key comes without them,
 * so neither the panel nor CodeMirror takes it for a shortcut.
 */
export function freeAltGr(e) {
  if (!e.ctrlKey || !e.altKey || !e.getModifierState?.('AltGraph')) return;
  for (const name of ['ctrlKey', 'altKey']) Object.defineProperty(e, name, { value: false });
}
