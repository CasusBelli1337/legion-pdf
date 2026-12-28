/**
 * Where the installed notices file is. electron-builder.yml's extraFiles put
 * THIRD-PARTY-NOTICES.txt in the install folder, beside the .exe; a
 * development run reads the repo's copy (the app path is the repo root). In a Mac
 * app the program is in Contents/MacOS and the notices are in Contents/Resources.
 */

import { dirname, join } from 'node:path';
import { NOTICES_FILE_NAME } from '@shared/product';

export interface NoticesLookup {
  packaged: boolean;
  platform: NodeJS.Platform;
  /** process.execPath – the installed .exe in a packaged build. */
  execPath: string;
  /** app.getAppPath() – the repo root in a development run. */
  appPath: string;
  exists(path: string): boolean;
}

function installFolder({ platform, execPath }: NoticesLookup): string {
  const beside = dirname(execPath);
  return platform === 'darwin' ? join(beside, '..', 'Resources') : beside;
}

export function noticesPathFor(lookup: NoticesLookup): string | null {
  const folder = lookup.packaged ? installFolder(lookup) : lookup.appPath;
  const candidate = join(folder, NOTICES_FILE_NAME);
  return lookup.exists(candidate) ? candidate : null;
}
