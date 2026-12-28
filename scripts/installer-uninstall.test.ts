// #seam:updater-cache-dir: build/installer.nsh deletes the update cache on a real uninstall by
// its folder name, which electron-updater derives from package.json's name. Renaming the package
// without updating the script would leave ~170 MB behind on every uninstall, silently.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
const SCRIPT = readFileSync(join(ROOT, 'build/installer.nsh'), 'utf8');
const PACKAGE = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string };

describe('uninstalling Legion PDF', () => {
  const block = /!macro customUnInstall([\s\S]*?)!macroend/.exec(SCRIPT)?.[1] ?? '';

  it("removes electron-updater's cache folder, named after the package", () => {
    expect(block).toContain(`RMDir /r "$LOCALAPPDATA\\${PACKAGE.name}-updater"`);
  });

  it('never while an update is installing itself from that folder', () => {
    const guarded =
      /\$\{ifNot\} \$\{isUpdated\}\s+RMDir \/r "\$LOCALAPPDATA\\[^"]+-updater"\s+\$\{endIf\}/;
    expect(block).toMatch(guarded);
  });
});
