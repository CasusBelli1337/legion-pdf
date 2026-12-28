// #seam:platform-words
/**
 * Everything the app says or keys differently on a Mac, in one table. A sentence that names the
 * system, its file manager or a key reads its words from here, so the same sentence is right on
 * both; platform.test.ts holds the rest of the app to that.
 *
 * Two rows, not three: Linux only ever runs the app in development and in the QA harnesses, where
 * it stands in for the Windows build and has to say exactly what that build says.
 */

export type PlatformId = 'windows' | 'mac';

export interface PlatformWords {
  /** The system by name: "Windows could not read that picture". */
  system: string;
  /** "Open the folder in ___." */
  fileManager: string;
  /** "Saved on ___." */
  thisComputer: string;
  /** "Your key is encrypted by ___." */
  keyKeeper: string;
  /** What to do when the system's own locked storage is not available. */
  unlockAdvice: string;
  /** "Start Legion PDF from ___." */
  startPlace: string;
  /** "… is longer than ___." */
  pathLimit: string;
  /** How to put several files into Combine without opening the app first; '' = not offered. */
  combineFromFiles: string;
  /** What the updater's restart failed at, and what to do about it. */
  installFailure: string;
}

const WORDS: Readonly<Record<PlatformId, PlatformWords>> = {
  windows: {
    system: 'Windows',
    fileManager: 'File Explorer',
    thisComputer: 'this PC',
    keyKeeper: 'Windows',
    unlockAdvice: 'Sign in to Windows normally and try again.',
    startPlace: 'the Start menu',
    pathLimit: 'Windows allows (260 characters)',
    combineFromFiles:
      ' – or select several files in File Explorer, right-click, and choose Combine in Legion PDF',
    installFailure:
      'Legion PDF could not start the installer. Try again, or download the update from the ' +
      'releases page.',
  },
  mac: {
    system: 'macOS',
    fileManager: 'Finder',
    thisComputer: 'this Mac',
    keyKeeper: "your Mac's Keychain",
    unlockAdvice: 'Open Keychain Access, unlock the login keychain, and try again.',
    startPlace: 'the Applications folder',
    pathLimit: 'macOS allows',
    // Finder has no such menu entry yet (docs/references/mac-build.md, "What a Mac does not have").
    combineFromFiles: '',
    // macOS replaces the app where it stands, which it will not do on a disk image or in Downloads.
    installFailure:
      'The update could not be installed. If Legion PDF is not in your Applications folder, quit ' +
      'it, drag it there in Finder, and open it from there. Then try again, or download the ' +
      'update from the releases page.',
  },
};

export function platformId(nodePlatform: string): PlatformId {
  return nodePlatform === 'darwin' ? 'mac' : 'windows';
}

/**
 * Where this code is running: the page is told by the preload (`window.librarius.platform`), the
 * main process knows. Neither (a unit test of the page) reads as Windows.
 */
function runningOn(): string {
  const scope = globalThis as {
    librarius?: { platform?: string };
    process?: { platform?: string };
  };
  return scope.librarius?.platform ?? scope.process?.platform ?? 'win32';
}

export function herePlatform(): PlatformId {
  return platformId(runningOn());
}

export function platformWords(platform: PlatformId = herePlatform()): PlatformWords {
  return WORDS[platform];
}

/** Keys a Mac gives another combination, not only another modifier. */
const MAC_KEYS: Readonly<Record<string, string>> = { 'Ctrl+Y': 'Ctrl+Shift+Z' };

/** The app's own name for a key ("Ctrl+Y") → the combination this platform presses for it. */
export function platformKey(shortcut: string, platform: PlatformId = herePlatform()): string {
  return platform === 'mac' ? (MAC_KEYS[shortcut] ?? shortcut) : shortcut;
}

/** How a Mac writes its modifiers, in the order Apple's menus put them. */
const MAC_MODIFIERS: readonly (readonly [string, string])[] = [
  ['Alt', '⌥'],
  ['Shift', '⇧'],
  ['Ctrl', '⌘'],
];
const MAC_KEY_NAMES: Readonly<Record<string, string>> = { Enter: 'Return', Plus: '+' };

/**
 * A key as this platform's readers know it: "Ctrl+Shift+S" on Windows, "⇧⌘S" on a Mac. Everything
 * in the app names keys the Windows way and shows them through here.
 */
export function keyLabel(shortcut: string, platform: PlatformId = herePlatform()): string {
  if (platform === 'windows') return shortcut;
  const parts = platformKey(shortcut, platform).split('+');
  // "Ctrl+-" and "Ctrl+Plus" split cleanly; no shortcut here ends in a bare "+".
  const key = parts.pop() ?? '';
  const marks = MAC_MODIFIERS.filter(([name]) => parts.includes(name)).map(([, mark]) => mark);
  return `${marks.join('')}${MAC_KEY_NAMES[key] ?? key}`;
}
