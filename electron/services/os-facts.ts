/**
 * Facts Windows states about itself, read from the environment by name. These
 * are not developer overrides (see `dev-overrides.ts`): they say where Windows
 * is, and they are needed to start a Windows program by its FULL path.
 *
 * WHY full paths: a program started by bare name ("powershell.exe") is looked
 * for in the current folder first, and the current folder of an app opened by
 * double-clicking a document is that document's folder. A file called
 * powershell.exe sent along with a .docx would be run in its place.
 */

import { win32 } from 'node:path';

const DEFAULT_WINDOWS = 'C:\\Windows';

/** A plain drive path such as `C:\Windows`: nothing relative, no share, no device. */
const DRIVE_FOLDER = /^[A-Za-z]:\\[^<>:"|?*/\r\n]*$/;

/** The Windows folder, from what Windows says, or the standard one when that is not a plain path. */
export function windowsFolder(stated: string | undefined = process.env['SystemRoot']): string {
  const folder = stated?.trim() ?? '';
  return DRIVE_FOLDER.test(folder) && !folder.includes('..') ? folder : DEFAULT_WINDOWS;
}

/** Windows PowerShell's fixed home under the Windows folder. */
export function windowsPowerShellPath(stated?: string): string {
  return win32.join(
    windowsFolder(stated),
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  );
}
