// #seam:installer-app-running: the installer must never close a Legion PDF that may hold unsaved
// work. electron-builder's own check force-closed it and lost unsaved Bates stamps (2026-12-27).
// The behaviour itself is proved on Windows (docs/references/updates.md); this keeps the script,
// and electron-builder's hook for it, from drifting back.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
const SCRIPT = readFileSync(join(ROOT, 'build/installer.nsh'), 'utf8');
const CODE = SCRIPT.split('\n')
  .filter((line) => !line.trimStart().startsWith(';'))
  .join('\n');
const block = /!macro customCheckAppRunning([\s\S]*?)!macroend/.exec(CODE)?.[1] ?? '';
const split = block.lastIndexOf('${Else}');
const silent = block.slice(0, split);
const byHand = block.slice(split);

describe('installing over an open Legion PDF', () => {
  it('asks to save and close, with Retry and Cancel, and closes nothing itself', () => {
    expect(CODE.replace(/\\\n\s*/g, '')).toContain(
      'Legion PDF is open.$\\r$\\n$\\r$\\nSave your work and close it, then click Retry. ' +
        'Cancel leaves everything as it is.'
    );
    expect(byHand).toContain('MB_RETRYCANCEL');
    expect(byHand).not.toMatch(/taskkill|Stop-Process|TerminateProcess/i);
  });

  it('asks nothing of a silent install, which would wait for an answer nobody can give', () => {
    expect(silent).toContain('${If} ${Silent}');
    expect(silent).not.toContain('MessageBox');
  });

  it('ends a hanging copy only for the in-app updater, never from the uninstaller', () => {
    expect(CODE.match(/taskkill/g)).toHaveLength(1);
    expect(silent).toMatch(
      /!ifndef BUILD_UNINSTALLER\s+\$\{If\} \$R0 = 1\s+\$\{AndIf\} \$\{isUpdated\}\s+nsExec::Exec `[^`]*taskkill/
    );
  });

  it('is still the hook electron-builder looks for', () => {
    const template = join(
      ROOT,
      'node_modules/app-builder-lib/templates/nsis/include/allowOnlyOneInstallerInstance.nsh'
    );
    expect(readFileSync(template, 'utf8')).toContain('!insertmacro customCheckAppRunning');
  });
});
