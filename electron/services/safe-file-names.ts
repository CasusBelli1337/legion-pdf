/**
 * The rules a file has to pass before this app writes it or hands it to the
 * operating system. Two lists on purpose: an ALLOW list of the types the app
 * actually produces (anything else is refused), and a DENY list of types the
 * OS runs when opened, which holds even inside the app's own folders where the
 * allow list does not apply.
 */

import { existsSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { WINDOWS_MAX_PATH } from '@shared/plain-errors';

/** Every type a save or an export can produce outside the app's own folders. */
export const WRITABLE_EXTENSIONS = ['pdf', 'docx', 'txt', 'png', 'jpg', 'jpeg', 'tif', 'tiff'];

/** What `app:openPath` may hand to the OS: documents and pictures, never a program. */
export const OPENABLE_EXTENSIONS = WRITABLE_EXTENSIONS;

/** Types the OS executes or auto-runs. Never written by this app, anywhere. */
const RUNNABLE_EXTENSIONS = new Set(
  (
    'app appimage application apk appref-ms bash bat chm cmd com command cpl csh desktop dll dmg ' +
    'exe gadget hta inf ins iso jar js jse ksh library-ms lnk mht mhtml msc msh msh1 msh2 msi msp ' +
    'mst ocx pif pkg pl ps1 ps1xml ps2 psc1 psc2 psd1 psm1 py pyw rb reg run scf scr sct ' +
    'search-ms searchconnector-ms service settingcontent-ms sh shb shs sys url vb vbe vbs ' +
    'website ws wsc wsf wsh xll zsh'
  ).split(' ')
);

/** Windows opens these as devices whatever extension follows, spaces before the dot included. */
const RESERVED_NAME =
  /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$|clock\$) *(\..*)?$/i;

/** True for `CON`, `nul.pdf`, `COM1 .txt`: a name Windows opens as a device in any folder. */
export function isReservedWindowsName(name: string): boolean {
  return RESERVED_NAME.test(name);
}

/** What one folder entry can hold: 255 UTF-16 units on NTFS, 255 bytes on Linux and macOS. */
const MAX_NAME = 255;

/**
 * Characters that draw nothing and change how a name reads: direction
 * overrides ("exe.fdp" shown as "pdf.exe"), zero-width spaces, the byte-order
 * mark, the soft hyphen, C1 controls, line separators, tag characters.
 */
const HIDDEN =
  /[\u007f-\u009f\u00ad\u061c\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\u{e0000}-\u{e007f}]/gu;

/**
 * The two zero-width joiners are real spelling in Persian, Hindi and emoji, so
 * they count as hidden only where they join nothing: at an edge of the name,
 * or beside an ASCII character.
 */
// eslint-disable-next-line no-control-regex -- "not ASCII" is the point
const STRAY_JOINER = /(?<![^\u0000-\u007f])[\u200c\u200d]|[\u200c\u200d](?![^\u0000-\u007f])/gu;

function withoutHidden(name: string): string {
  return name.replace(HIDDEN, '').replace(STRAY_JOINER, '');
}

/** True when a name carries a character nobody can see. */
export function hasHiddenCharacter(name: string): boolean {
  return withoutHidden(name) !== name;
}

/** Lower-case extension without the dot; '' when there is none. */
export function extensionOf(path: string): string {
  return extname(path).slice(1).toLowerCase();
}

/** `\\.\pipe\x`, `\\?\Volume{…}` and the like: devices, never a file an attorney chose. */
export function isDevicePath(path: string): boolean {
  const normal = path.replaceAll('/', '\\');
  if (!/^\\\\[.?]\\/.test(normal)) return false;
  // `\\?\C:\…` is only the long-path spelling of an ordinary drive path.
  return !/^\\\\\?\\[a-z]:\\/i.test(normal);
}

/** `\\server\share\…` (either slash). Reaching one makes Windows log in to that server. */
export function isNetworkPath(path: string): boolean {
  if (!/^[\\/]{2}[^\\/]/.test(path) || isDevicePath(path)) return false;
  // `\\?\C:\…` is a drive. A server whose name merely starts with `.` or `?` is still a server.
  return !/^[\\/]{2}\?[\\/][a-z]:[\\/]/i.test(path);
}

/** `\\server\share`, lower-cased – what a "trust this share" answer is remembered by. */
export function networkShareOf(path: string): string {
  const [server = '', share = ''] = path.replaceAll('/', '\\').slice(2).split('\\');
  return `\\\\${server}\\${share}`.toLowerCase();
}

/** The last path part, read the way the platform that will open it reads it. */
function nameOf(path: string, platform: NodeJS.Platform): string {
  return platform === 'win32' ? (path.split(/[\\/]/).pop() ?? '') : basename(path);
}

/** Why Windows would not create or open exactly this name, or null when it would. */
export function windowsNameProblem(name: string): string | null {
  // A colon would also name an alternate data stream: "report.pdf:run.bat".
  if (/[<>:"|?*]/.test(name)) return 'has a character Windows does not allow';
  // Windows drops a trailing dot or space, so "x.bat." would become "x.bat".
  if (/[. ]$/.test(name)) return 'ends in a dot or a space';
  if (RESERVED_NAME.test(name)) return 'is a name Windows keeps for a device';
  return null;
}

/** The part of a Windows path after its drive or its `\\`, or null when it has neither. */
function afterWindowsRoot(path: string): string | null {
  const normal = path.replaceAll('/', '\\').replace(/^\\\\\?\\/, '');
  if (/^[a-z]:\\/i.test(normal)) return normal.slice(3);
  return /^\\\\[^\\]/.test(normal) ? normal.slice(2) : null;
}

/**
 * A full Windows path with nothing in it but folders and a file name: a drive
 * letter or a share at the front, no stream, no wildcard, no device name.
 */
export function isPlainWindowsPath(path: string): boolean {
  const rest = isDevicePath(path) ? null : afterWindowsRoot(path);
  if (rest === null) return false;
  const parts = rest.split('\\');
  if (parts.some((part) => /[<>:"|?*]/.test(part))) return false;
  return windowsNameProblem(parts.at(-1) ?? '') === null;
}

function tooLong(name: string, platform: NodeJS.Platform): boolean {
  return (platform === 'win32' ? name.length : Buffer.byteLength(name)) > MAX_NAME;
}

function nameProblem(name: string, platform: NodeJS.Platform): string | null {
  if (name.length === 0 || name === '.' || name === '..') return 'has no file name';
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
  if (/[\u0000-\u001f]/.test(name)) return 'has a character that cannot be in a file name';
  if (tooLong(name, platform)) return 'is too long for a file name';
  return platform === 'win32' ? windowsNameProblem(name) : null;
}

/** Throws a plain sentence when `path` is not a file this app may create. */
export function assertWritableName(
  path: string,
  allowed: readonly string[] | null,
  platform: NodeJS.Platform = process.platform
): void {
  const name = nameOf(path, platform);
  const problem = isDevicePath(path) ? 'is a device, not a file' : nameProblem(name, platform);
  if (problem !== null) {
    const shown = name.length > 80 ? `${name.slice(0, 80)}…` : name;
    throw new Error(`"${shown}" ${problem}, so nothing was saved there.`);
  }
  const extension = extensionOf(name);
  if (RUNNABLE_EXTENSIONS.has(extension)) {
    throw new Error(`Legion PDF does not save files ending in .${extension}. Nothing was saved.`);
  }
  if (allowed !== null && !allowed.includes(extension)) {
    throw new Error(`Only a ${listOf(allowed)} file can be saved here, not "${name}".`);
  }
}

function listOf(extensions: readonly string[]): string {
  return extensions.map((extension) => `.${extension}`).join(' or ');
}

/** Long enough for any caption-style name; leaves the folder its share of the 260. */
const MAX_SUGGESTED = 150;

/**
 * The name a save dialog opens with. A suggestion can come from the page or
 * from a hostile document's own name, so only its last part is used – never a
 * folder, which on Windows could be `\\server\share` and make the dialog log
 * in there – and everything a name could hide or abuse is taken out. Held to
 * the Windows rules on every platform; never throws.
 */
export function safeSuggestedName(suggestion: string, extension: string): string {
  const last = suggestion.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is replaced
  const visible = withoutHidden(last).replace(/[\u0000-\u001f<>:"|?*]/g, '_');
  const trimmed = visible.replace(/[. ]+$/, '').trimStart();
  const stem = trimmed.toLowerCase().endsWith(`.${extension}`)
    ? trimmed.slice(0, -(extension.length + 1))
    : trimmed;
  const clipped = [...stem]
    .slice(0, MAX_SUGGESTED)
    .join('')
    .replace(/[. ]+$/, '');
  const base = clipped.length === 0 ? 'Document' : clipped;
  return `${RESERVED_NAME.test(base) ? '_' : ''}${base}.${extension}`;
}

/** What a NEW name must also pass: nothing hidden in it, and on Windows a path that fits. */
function assertNewName(target: string, name: string, platform: NodeJS.Platform): void {
  if (hasHiddenCharacter(name)) {
    throw new Error(
      'That name has a hidden character in it, the kind used to disguise what a file is, ' +
        'so nothing was saved. Type the name again by hand.'
    );
  }
  if (platform === 'win32' && target.length >= WINDOWS_MAX_PATH) {
    throw new Error(
      `That folder and name together are longer than Windows allows (${WINDOWS_MAX_PATH} ` +
        'characters), so nothing was saved. Choose a shorter name, or a folder nearer the top ' +
        'of the drive.'
    );
  }
}

/**
 * The path a save dialog returned, made safe to write: the operation's own
 * extension is forced on (a name typed as "notes" or "run.bat" gains ".pdf"),
 * and when that changes the name, an existing file is not replaced – the
 * dialog only asked about the name the attorney typed.
 */
export function checkedSaveTarget(
  chosen: string,
  extensions: readonly string[],
  exists: (path: string) => boolean = existsSync,
  platform: NodeJS.Platform = process.platform
): string {
  const [first] = extensions;
  if (first === undefined) throw new Error('No file type was given for this save.');
  const target = extensions.includes(extensionOf(chosen)) ? chosen : `${chosen}.${first}`;
  assertWritableName(target, extensions, platform);
  const name = nameOf(target, platform);
  assertNewName(target, name, platform);
  if (target !== chosen && exists(target)) {
    throw new Error(
      `"${name}" is already in that folder. Choose another name, or pick that file itself to replace it.`
    );
  }
  return target;
}
