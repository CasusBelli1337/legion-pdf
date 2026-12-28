/**
 * Which command-line switches an installed copy refuses to start with. A release
 * build refuses the debugging ones (another program could drive the app and read
 * the open documents); only a test build made for Windows QA keeps them.
 */

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  TEST_BUILD_FIELD,
  TEST_BUILD_VALUE,
  buildKindFrom,
  readBuildKind,
  refusalText,
  refuseUnsafeLaunch,
  refusedSwitches,
} from './launch-hardening';

const REPO = join(import.meta.dirname, '..', '..');
const read = (path: string): string => readFileSync(join(REPO, path), 'utf8');

const present =
  (...names: string[]) =>
  (name: string): boolean =>
    names.includes(name);

function appFolder(packageJson: unknown): string {
  const folder = mkdtempSync(join(tmpdir(), 'app-'));
  writeFileSync(join(folder, 'package.json'), JSON.stringify(packageJson));
  return folder;
}

describe('what kind of build is running', () => {
  it('is development unpackaged, test only when marked, release otherwise', () => {
    expect(buildKindFrom(false, { [TEST_BUILD_FIELD]: TEST_BUILD_VALUE })).toBe('development');
    expect(buildKindFrom(true, { [TEST_BUILD_FIELD]: TEST_BUILD_VALUE })).toBe('test');
    expect(buildKindFrom(true, { version: '0.9.0' })).toBe('release');
    expect(buildKindFrom(true, { [TEST_BUILD_FIELD]: 'Test' })).toBe('release');
    expect(buildKindFrom(true, null)).toBe('release');
  });

  it("reads the installed app's own package.json, and an unreadable one is a release", () => {
    const test = appFolder({ version: '0.9.1', [TEST_BUILD_FIELD]: TEST_BUILD_VALUE });
    expect(readBuildKind({ isPackaged: true, getAppPath: () => test })).toBe('test');
    const missing = join(tmpdir(), 'no-such-app-folder');
    expect(readBuildKind({ isPackaged: true, getAppPath: () => missing })).toBe('release');
  });
});

describe('the switches each kind refuses', () => {
  const debugging = ['remote-debugging-port', 'remote-allow-origins', 'remote-debugging-pipe'];

  it('a release build refuses the debugging switches and the inspector', () => {
    for (const name of [...debugging, 'inspect', 'inspect-brk', 'log-net-log']) {
      expect(refusedSwitches('release', present(name))).toEqual([name]);
    }
  });

  it('a test build keeps only what Windows QA uses', () => {
    expect(refusedSwitches('test', present(...debugging, 'log-net-log'))).toEqual([]);
    expect(refusedSwitches('test', present('inspect', 'no-sandbox'))).toEqual([
      'inspect',
      'no-sandbox',
    ]);
  });

  it('every installed build refuses switches that weaken the sandbox or start other programs', () => {
    for (const name of ['no-sandbox', 'disable-web-security', 'renderer-cmd-prefix', 'js-flags']) {
      expect(refusedSwitches('release', present(name))).toEqual([name]);
      expect(refusedSwitches('test', present(name))).toEqual([name]);
    }
  });

  it('a development run refuses nothing, and the installer and Explorer switches pass', () => {
    expect(refusedSwitches('development', present(...debugging, 'no-sandbox'))).toEqual([]);
    expect(refusedSwitches('release', present('combine', 'updated', 'force-run'))).toEqual([]);
  });
});

describe('a refused launch', () => {
  function fakeApp(kind: 'release' | 'test', switches: string[]) {
    const folder = appFolder(kind === 'test' ? { [TEST_BUILD_FIELD]: TEST_BUILD_VALUE } : {});
    return {
      isPackaged: true,
      getAppPath: () => folder,
      exit: vi.fn(),
      commandLine: { hasSwitch: present(...switches), removeSwitch: vi.fn() },
    };
  }

  it('removes the switch, says so in plain words and ends the process', () => {
    const app = fakeApp('release', ['remote-debugging-port']);
    const show = vi.fn();
    expect(refuseUnsafeLaunch(app, show)).toBe(true);
    expect(app.commandLine.removeSwitch).toHaveBeenCalledWith('remote-debugging-port');
    expect(show).toHaveBeenCalledWith('Legion PDF did not start', expect.any(String));
    expect(app.exit).toHaveBeenCalledWith(1);
  });

  it('lets an ordinary launch, and a test build under QA, go on untouched', () => {
    for (const app of [
      fakeApp('release', ['combine']),
      fakeApp('test', ['remote-debugging-port']),
    ]) {
      const show = vi.fn();
      expect(refuseUnsafeLaunch(app, show)).toBe(false);
      expect(show).not.toHaveBeenCalled();
      expect(app.exit).not.toHaveBeenCalled();
    }
  });

  it('names the switch and the way back, without an em dash', () => {
    const { message } = refusalText(['remote-debugging-port']);
    expect(message).toContain('--remote-debugging-port');
    expect(message).toContain('another program could drive the app');
    expect(message).toContain('Start menu');
    expect(message).not.toContain('—');
  });
});

describe('the pieces that must agree (#seam:test-build-mark)', () => {
  it('main.ts refuses before it takes the single-instance lock', () => {
    const main = read('electron/main.ts');
    const refuse = main.indexOf('refuseUnsafeLaunch(app');
    expect(refuse).toBeGreaterThan(0);
    expect(refuse).toBeLessThan(main.indexOf('requestSingleInstanceLock()'));
  });

  it('only a --test-version build is marked, and the release script demands a release', () => {
    const mark = `--config.extraMetadata.${TEST_BUILD_FIELD}=${TEST_BUILD_VALUE}`;
    expect(read('scripts/build-win-vm.ps1')).toMatch(
      new RegExp(`if \\(\\$Version\\) \\{[^\\n]*${mark.replaceAll('.', '\\.')}`)
    );
    expect(read('scripts/check-packaged-app.mjs')).toContain(
      `packageJson.${TEST_BUILD_FIELD} === '${TEST_BUILD_VALUE}'`
    );
    expect(read('scripts/release-github.sh')).toContain("'kind       release'");
  });

  it('switches off the inspector, NODE_OPTIONS and run-as-Node in the program itself', () => {
    const fuses = /electronFuses:\n((?: {2}.*\n)+)/.exec(read('electron-builder.yml'))?.[1] ?? '';
    expect(fuses).toContain('enableNodeCliInspectArguments: false');
    expect(fuses).toContain('enableNodeOptionsEnvironmentVariable: false');
    expect(fuses).toContain('runAsNode: false');
  });
});
