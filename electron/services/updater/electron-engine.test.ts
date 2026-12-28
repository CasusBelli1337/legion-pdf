import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnginePlan, UpdateLog } from './engine';

/** electron-updater's two installers, as far as the engine drives them. */
class FakeUpdater extends EventEmitter {
  static made: FakeUpdater[] = [];
  autoDownload = true;
  autoInstallOnAppQuit = true;
  quitAndInstall = vi.fn();
  checkForUpdates = vi.fn(async () => ({
    isUpdateAvailable: true,
    updateInfo: { version: '0.11.0', releaseNotes: 'New' },
  }));
  downloadUpdate = vi.fn(async () => ['/cache/legion-librarius-updater/pending/update.zip']);
  constructor() {
    super();
    FakeUpdater.made.push(this);
  }
}
class FakeNsis extends FakeUpdater {}
class FakeMac extends FakeUpdater {}
vi.mock('electron-updater', () => ({ default: { NsisUpdater: FakeNsis, MacUpdater: FakeMac } }));

const { createEngine } = await import('./electron-engine');
const log: UpdateLog = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

function engine(plan: EnginePlan) {
  const userData = mkdtempSync(join(tmpdir(), 'legion-engine-'));
  const made = createEngine(plan, userData, log);
  const updater = FakeUpdater.made.at(-1);
  if (made === null || updater === undefined) throw new Error('no engine');
  return { made, updater, note: join(userData, 'update-installing.json') };
}

beforeEach(() => {
  FakeUpdater.made = [];
});

describe('each installed build uses its own updater, and none does anything by itself', () => {
  it.each([
    ['nsis', FakeNsis],
    ['mac', FakeMac],
  ] as const)('%s', (installer, kind) => {
    const { updater } = engine({ kind: 'release', installer });
    expect(updater).toBeInstanceOf(kind);
    expect(updater.autoDownload).toBe(false);
    expect(updater.autoInstallOnAppQuit).toBe(false);
  });

  it('makes nothing when the updater is off', () => {
    expect(createEngine({ kind: 'off', reason: 'x' }, '/x', log)).toBeNull();
    expect(FakeUpdater.made).toEqual([]);
  });
});

describe('restart and install', () => {
  it('runs the Windows installer silently and reopens the app, as before', async () => {
    const { made, updater, note } = engine({ kind: 'release', installer: 'nsis' });
    await made.check();
    await made.download(vi.fn());
    made.install(vi.fn());
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
    expect(JSON.parse(readFileSync(note, 'utf8'))).toEqual({
      version: '0.11.0',
      pendingDir: '/cache/legion-librarius-updater/pending',
    });
  });

  it('hears it when macOS refuses the new app after the restart was asked for', async () => {
    const { made, updater, note } = engine({ kind: 'release', installer: 'mac' });
    await made.check();
    await made.download(vi.fn());
    const onFailure = vi.fn();
    made.install(onFailure);
    expect(updater.quitAndInstall).toHaveBeenCalledWith();
    expect(existsSync(note)).toBe(true);
    expect(onFailure).not.toHaveBeenCalled();
    const refusal = new Error('Code signature did not pass validation');
    updater.emit('error', refusal);
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(refusal);
  });
});
