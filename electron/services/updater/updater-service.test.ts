import { describe, expect, it, vi } from 'vitest';
import type { UpdateState } from '@shared/types';
import type { EngineRelease, UpdateEngine } from './engine';
import { UpdaterService } from './updater-service';
import type { UpdaterTimers } from './updater-service';

/** A fake electron-updater whose every answer the test decides. */
class FakeEngine implements UpdateEngine {
  next: () => Promise<EngineRelease | null> = async () => null;
  downloadSteps: number[] = [25.4, 50, 99.9, 100];
  downloadFails: unknown = null;
  installThrows = false;
  installs = 0;
  checks = 0;

  async check(): Promise<EngineRelease | null> {
    this.checks += 1;
    return this.next();
  }

  async download(onPercent: (percent: number) => void): Promise<void> {
    for (const step of this.downloadSteps) onPercent(step);
    if (this.downloadFails !== null) throw this.downloadFails;
  }

  refuse: (error: unknown) => void = () => undefined;

  install(onFailure: (error: unknown) => void): void {
    if (this.installThrows) throw new Error('spawn EACCES');
    this.refuse = onFailure;
    this.installs += 1;
  }
}

/** Timers the test fires by hand. */
function manualTimers() {
  const pending: Array<{ callback: () => void; ms: number; repeat: boolean }> = [];
  const timers: UpdaterTimers = {
    setTimeout: (callback, ms) => pending.push({ callback, ms, repeat: false }),
    setInterval: (callback, ms) => pending.push({ callback, ms, repeat: true }),
    clear: vi.fn(),
  };
  return { timers, pending };
}

function setup(options: { noEngine?: boolean; unsaved?: string[] } = {}) {
  const engine = new FakeEngine();
  const emitted: UpdateState[] = [];
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const { timers, pending } = manualTimers();
  const service = new UpdaterService({
    engine: options.noEngine === true ? null : engine,
    currentVersion: '0.7.0',
    emit: (state) => emitted.push(state),
    unsavedDocuments: () => options.unsaved ?? [],
    log,
    timers,
    schedule: { firstCheckMs: 30_000, everyMs: 14_400_000 },
  });
  return { engine, service, emitted, log, pending };
}

const NEWER: EngineRelease = { version: '0.8.1', releaseNotes: '<p>Faster saving</p>' };
const RELEASE = { version: '0.8.1', notes: ['Faster saving'] };

describe('no feed = silence', () => {
  it('does nothing at all without an engine: no timers, no states, no errors', async () => {
    const { service, emitted, pending, log } = setup({ noEngine: true });
    service.start();
    expect(pending).toEqual([]);
    expect(await service.check()).toBe('inactive');
    await service.download();
    expect(service.install()).toEqual({ outcome: 'not-ready' });
    expect(emitted).toEqual([]);
    expect(service.getState()).toEqual({ status: 'idle' });
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('treats an offline or rate-limited check as silence: back to idle, logged only', async () => {
    const { engine, service, emitted, log } = setup();
    engine.next = async () => {
      throw Object.assign(new Error('net::ERR_INTERNET_DISCONNECTED'), { code: 'ENOTFOUND' });
    };
    expect(await service.check()).toBe('failed');
    expect(service.getState()).toEqual({ status: 'idle' });
    expect(emitted.map((state) => state.status)).toEqual(['checking', 'idle']);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('keeps the triangle when a later check fails', async () => {
    const { engine, service } = setup();
    engine.next = async () => NEWER;
    await service.check();
    engine.next = async () => {
      throw new Error('HttpError: 403 rate limit exceeded');
    };
    expect(await service.check()).toBe('failed');
    expect(service.getState()).toEqual({ status: 'available', release: RELEASE });
  });
});

describe('the quiet schedule', () => {
  it('checks once a little after start-up and then every few hours, never at launch', () => {
    const { engine, service, pending } = setup();
    service.start();
    expect(engine.checks).toBe(0);
    expect(pending.map(({ ms, repeat }) => [ms, repeat])).toEqual([
      [30_000, false],
      [14_400_000, true],
    ]);
    service.start();
    expect(pending).toHaveLength(2);
  });

  it('skips a timed check while downloading, when ready, or while an error is on show', async () => {
    const { engine, service, pending } = setup();
    service.start();
    engine.next = async () => NEWER;
    pending[0]?.callback();
    await vi.waitFor(() => expect(service.getState().status).toBe('available'));
    engine.downloadFails = new Error('socket hang up');
    await service.download();
    expect(service.getState().status).toBe('error');
    pending[1]?.callback();
    expect(engine.checks).toBe(1);
  });
});

describe('checking', () => {
  it('goes idle → checking → available with the version and plain-text notes', async () => {
    const { engine, service, emitted } = setup();
    engine.next = async () => NEWER;
    expect(await service.check()).toBe('available');
    expect(emitted).toEqual([{ status: 'checking' }, { status: 'available', release: RELEASE }]);
  });

  it('says up to date, and shows nothing, when there is nothing newer', async () => {
    const { service, emitted } = setup();
    expect(await service.check()).toBe('up-to-date');
    expect(emitted.at(-1)).toEqual({ status: 'idle' });
  });

  it('ignores a feed that offers the same or an older version', async () => {
    const { engine, service, log } = setup();
    engine.next = async () => ({ version: '0.7.0' });
    expect(await service.check()).toBe('up-to-date');
    engine.next = async () => ({ version: '0.6.0' });
    expect(await service.check()).toBe('up-to-date');
    expect(service.getState()).toEqual({ status: 'idle' });
    expect(log.warn).toHaveBeenCalledTimes(2);
  });

  it('shares one request between a menu check and a timed check that overlap', async () => {
    const { engine, service } = setup();
    let answer: (release: EngineRelease) => void = () => undefined;
    engine.next = () => new Promise((resolve) => (answer = resolve));
    const first = service.check();
    const second = service.check();
    answer(NEWER);
    expect(await Promise.all([first, second])).toEqual(['available', 'available']);
    expect(engine.checks).toBe(1);
  });

  it('reports an update in hand without asking the server again', async () => {
    const { engine, service } = setup();
    engine.next = async () => NEWER;
    await service.check();
    await service.download();
    expect(await service.check()).toBe('available');
    expect(engine.checks).toBe(1);
    expect(service.getState().status).toBe('ready');
  });

  it('never lets a slow check overwrite a download the attorney started meanwhile', async () => {
    const { engine, service } = setup();
    engine.next = async () => NEWER;
    await service.check();
    let answer: (release: EngineRelease | null) => void = () => undefined;
    engine.next = () => new Promise((resolve) => (answer = resolve));
    const pendingCheck = service.check();
    await service.download();
    answer(null);
    expect(await pendingCheck).toBe('available');
    expect(service.getState().status).toBe('ready');
  });
});

describe('downloading', () => {
  async function available() {
    const harness = setup();
    harness.engine.next = async () => NEWER;
    await harness.service.check();
    harness.emitted.length = 0;
    return harness;
  }

  it('streams whole percents and ends ready', async () => {
    const { service, emitted } = await available();
    await service.download();
    expect(emitted).toEqual([
      { status: 'downloading', release: RELEASE, percent: 0 },
      { status: 'downloading', release: RELEASE, percent: 25 },
      { status: 'downloading', release: RELEASE, percent: 50 },
      { status: 'downloading', release: RELEASE, percent: 99 },
      { status: 'downloading', release: RELEASE, percent: 100 },
      { status: 'ready', release: RELEASE },
    ]);
  });

  it('turns a failed download into a plain-English error that can be retried', async () => {
    const { engine, service } = await available();
    engine.downloadFails = Object.assign(new Error('sha512 checksum mismatch'), {
      code: 'ERR_CHECKSUM_MISMATCH',
    });
    await service.download();
    expect(service.getState()).toEqual({
      status: 'error',
      release: RELEASE,
      message:
        'The update was downloaded but arrived damaged, so it was thrown away and nothing was ' +
        'installed. Try again.',
    });
    engine.downloadFails = null;
    await service.download();
    expect(service.getState().status).toBe('ready');
  });

  it('refuses an update that is not signed by the publisher', async () => {
    const { engine, service } = await available();
    engine.downloadFails = Object.assign(new Error('not signed by the application owner'), {
      code: 'ERR_UPDATER_INVALID_SIGNATURE',
    });
    await service.download();
    const state = service.getState();
    expect(state.status === 'error' && state.message).toBe(
      "The update was downloaded but was not signed by Legion PDF's publisher, so nothing was " +
        'installed. Please tell whoever sent you Legion PDF.'
    );
  });

  it('does nothing when there is nothing to download', async () => {
    const { service, emitted } = setup();
    await service.download();
    expect(emitted).toEqual([]);
  });
});

describe('installing: never over unsaved work', () => {
  async function ready(unsaved: string[] = []) {
    const harness = setup({ unsaved });
    harness.engine.next = async () => NEWER;
    await harness.service.check();
    await harness.service.download();
    return harness;
  }

  it('refuses while a document has unsaved changes, and names it', async () => {
    const { engine, service } = await ready(['Smith Deposition.pdf']);
    expect(service.install()).toEqual({ outcome: 'unsaved', fileNames: ['Smith Deposition.pdf'] });
    expect(engine.installs).toBe(0);
    expect(service.getState().status).toBe('ready');
  });

  it('hands over to the installer once everything is saved', async () => {
    const { engine, service } = await ready();
    expect(service.install()).toEqual({ outcome: 'restarting' });
    expect(engine.installs).toBe(1);
  });

  it('will not install before the download has finished', async () => {
    const { engine, service } = setup();
    engine.next = async () => NEWER;
    await service.check();
    expect(service.install()).toEqual({ outcome: 'not-ready' });
    expect(engine.installs).toBe(0);
  });

  it('says so when the installer cannot start, and offers the retry', async () => {
    const { engine, service } = await ready();
    engine.installThrows = true;
    const outcome = service.install();
    expect(outcome.outcome).toBe('failed');
    expect(service.getState().status).toBe('error');
  });

  it('says so when macOS turns the new app away after the restart was promised', async () => {
    const { engine, service } = await ready();
    expect(service.install()).toEqual({ outcome: 'restarting' });
    engine.refuse(new Error('Code signature did not pass validation'));
    expect(service.getState()).toMatchObject({ status: 'error', release: { version: '0.8.1' } });
  });
});
