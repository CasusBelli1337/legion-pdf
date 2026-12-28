/**
 * The last check before a path is handed to the operating system's shell
 * (`app:openPath`, `app:showInFolder`). The token already proved main issued
 * the path for opening; this looks at the path as it stands on the disk NOW,
 * because a file can be replaced between the save and the click.
 *
 * Two things can happen to a target and no others: it is SHOWN (selected in
 * the file manager, which runs nothing) or it is OPENED in its own program,
 * and only an ordinary file of a document or picture type is ever opened.
 */

import {
  OPENABLE_EXTENSIONS,
  extensionOf,
  isDevicePath,
  windowsNameProblem,
} from './safe-file-names';

/** What is at the target now; null when nothing is. */
export interface TargetFacts {
  /** An ordinary file, a link followed. */
  file: boolean;
  /** A folder, a link followed: a junction to a folder is a folder. */
  folder: boolean;
  /** The target itself is a symbolic link or a junction. */
  link: boolean;
}

export type ShellAction = 'show' | 'open';

const GONE = 'That file is no longer where it was saved, so there is nothing to show.';
const NOT_A_DOCUMENT = 'Legion PDF only opens documents and pictures it saved itself.';

/** The last part of the path; '' for a bare drive or the root, which have none. */
function leafOf(target: string, platform: NodeJS.Platform): string {
  const parts =
    platform === 'win32' ? target.replace(/^[a-z]:/i, '').split(/[\\/]/) : target.split('/');
  return parts.filter((part) => part.length > 0).pop() ?? '';
}

/**
 * Refuses a path the shell would read as something other than the file it
 * names: a device, and on Windows a stream (`a.pdf:b`), a device name
 * (`NUL.pdf`) or a name whose trailing dot or space Windows would drop.
 */
function assertPlainTarget(target: string, platform: NodeJS.Platform): void {
  const leaf = leafOf(target, platform);
  const odd =
    isDevicePath(target) ||
    (platform === 'win32' && leaf !== '' && windowsNameProblem(leaf) !== null);
  if (odd) throw new Error(NOT_A_DOCUMENT);
}

/** `app:showInFolder`: the target must be plain and must still be there. */
export function assertShowable(
  target: string,
  facts: TargetFacts | null,
  platform: NodeJS.Platform = process.platform
): void {
  assertPlainTarget(target, platform);
  if (facts === null) throw new Error(GONE);
}

/**
 * `app:openPath`: a folder is shown, never opened (a folder can be a program
 * on a Mac). A link to a file is not followed: the type was checked on the
 * link's name, and what it points at could be anything. Everything else must
 * be an ordinary file of a type this app writes.
 */
export function shellActionFor(
  target: string,
  facts: TargetFacts | null,
  platform: NodeJS.Platform = process.platform
): ShellAction {
  assertShowable(target, facts, platform);
  if (facts?.folder === true) return 'show';
  const ordinary = facts?.file === true && !facts.link;
  if (!ordinary || !OPENABLE_EXTENSIONS.includes(extensionOf(leafOf(target, platform)))) {
    throw new Error(NOT_A_DOCUMENT);
  }
  return 'open';
}
