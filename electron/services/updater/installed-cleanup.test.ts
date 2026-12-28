import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RETRY_AFTER_MS,
  clearInstalledUpdate,
  clearInstalledUpdateSoon,
  installNotePath,
  isUpdaterPendingDir,
  writeInstallNote,
} from './installed-cleanup';

const QUIET = { info: () => undefined, warn: () => undefined, error: () => undefined };

let root = '';
let userData = '';
let pending = '';
let installer = '';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'legion-updater-cache-'));
  userData = join(root, 'Legion PDF');
  pending = join(root, 'legion-librarius-updater', 'pending');
  installer = join(pending, 'LegionPDF-0.8.1-Setup.exe');
  mkdirSync(userData, { recursive: true });
  mkdirSync(pending, { recursive: true });
  writeFileSync(installer, 'installer bytes');
  writeFileSync(join(pending, 'update-info.json'), '{}');
});

afterEach(() => {
  chmodSync(join(root, 'legion-librarius-updater'), 0o755);
  rmSync(root, { recursive: true, force: true });
});

describe('the downloaded installer after an update', () => {
  it('is removed on the first start of the version it installed', () => {
    writeInstallNote(installNotePath(userData), { version: '0.8.1', pendingDir: pending });

    expect(clearInstalledUpdate(installNotePath(userData), '0.8.1', QUIET)).toBe('cleared');
    expect(existsSync(pending)).toBe(false);
    expect(existsSync(installNotePath(userData))).toBe(false);
  });

  it('is kept when the install did not take, so trying again needs no new download', () => {
    writeInstallNote(installNotePath(userData), { version: 'v0.8.1', pendingDir: pending });

    expect(clearInstalledUpdate(installNotePath(userData), '0.8.0', QUIET)).toBe('kept');
    expect(existsSync(installer)).toBe(true);
    expect(existsSync(installNotePath(userData))).toBe(false);
  });

  it('never removes a folder that is not the updater cache, whatever the note says', () => {
    const documents = join(root, 'Documents');
    mkdirSync(documents);
    writeInstallNote(installNotePath(userData), { version: '0.8.1', pendingDir: documents });

    expect(clearInstalledUpdate(installNotePath(userData), '0.8.1', QUIET)).toBe('kept');
    expect(existsSync(documents)).toBe(true);
  });

  it('does nothing without a note, and drops a garbled one without touching the cache', () => {
    expect(clearInstalledUpdate(installNotePath(userData), '0.8.1', QUIET)).toBe('none');
    writeFileSync(installNotePath(userData), '{ not json');
    expect(clearInstalledUpdate(installNotePath(userData), '0.8.1', QUIET)).toBe('kept');
    expect(existsSync(installer)).toBe(true);
  });

  // On Windows the installer is still running (it started this copy) at first start: EPERM.
  // A folder whose parent cannot be written to stands in for that here.
  it('keeps its note while the installer is still in use, and tries again until it can', () => {
    const notePath = installNotePath(userData);
    writeInstallNote(notePath, { version: '0.8.1', pendingDir: pending });
    const later: Array<{ run: () => void; ms: number }> = [];
    const cache = join(root, 'legion-librarius-updater');
    chmodSync(cache, 0o555);

    const first = clearInstalledUpdateSoon(notePath, '0.8.1', QUIET, (run, ms) =>
      later.push({ run, ms })
    );
    expect(first).toBe('busy');
    expect(existsSync(notePath)).toBe(true);
    expect(later.map((step) => step.ms)).toEqual([RETRY_AFTER_MS[0]]);

    later[0]?.run();
    expect(later.map((step) => step.ms)).toEqual(RETRY_AFTER_MS.slice(0, 2));

    chmodSync(cache, 0o755);
    later[1]?.run();
    expect(existsSync(pending)).toBe(false);
    expect(existsSync(notePath)).toBe(false);
    expect(later).toHaveLength(2);
  });

  it('gives up for this run after the last try, leaving the note for the next start', () => {
    const notePath = installNotePath(userData);
    writeInstallNote(notePath, { version: '0.8.1', pendingDir: pending });
    const cache = join(root, 'legion-librarius-updater');
    chmodSync(cache, 0o555);
    const later: Array<() => void> = [];
    clearInstalledUpdateSoon(notePath, '0.8.1', QUIET, (run) => later.push(run), [1, 2]);
    while (later.length > 0) later.shift()?.();
    chmodSync(cache, 0o755);

    expect(existsSync(pending)).toBe(true);
    expect(existsSync(notePath)).toBe(true);
    expect(clearInstalledUpdate(notePath, '0.8.1', QUIET)).toBe('cleared');
  });

  it('recognises only electron-updater pending folders', () => {
    expect(isUpdaterPendingDir(pending)).toBe(true);
    expect(isUpdaterPendingDir(join(root, 'legion-librarius-updater'))).toBe(false);
    expect(isUpdaterPendingDir(join(root, 'Documents', 'pending'))).toBe(false);
  });
});
