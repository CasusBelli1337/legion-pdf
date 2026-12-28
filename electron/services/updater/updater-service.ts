/**
 * The updater's state machine: idle → checking → available →
 * downloading(percent) → ready, with error for a download or install the
 * attorney started. Owner's brief: a polite heads-up, nothing forced, nothing
 * required. So:
 *
 * - checks run quietly a little after start-up and every few hours; one that
 *   fails (offline, rate-limited, no release yet) is logged and otherwise
 *   silent, and the state goes back to where it was;
 * - nothing downloads until the attorney says "Update now";
 * - nothing installs until the attorney says "Restart and install", and not
 *   then either while a document has unsaved changes.
 *
 * Electron-free: the engine, the clock and the unsaved-work lookup are
 * injected, so every branch is a unit test (updater-service.test.ts).
 */

import type {
  UpdateCheckOutcome,
  UpdateInstallOutcome,
  UpdateRelease,
  UpdateState,
} from '@shared/types';
import type { EngineRelease, UpdateEngine, UpdateLog } from './engine';
import { INSTALL_FAILURE_TEXT, describeError, downloadFailureText } from './failure-text';
import { releaseNoteLines } from './release-notes';
import { displayVersion, isNewerVersion } from './version';

export interface UpdaterTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  setInterval(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface UpdateSchedule {
  firstCheckMs: number;
  everyMs: number;
}

/** Half a minute after start-up (never in the way of opening a file), then every four hours. */
export const DEFAULT_SCHEDULE: UpdateSchedule = { firstCheckMs: 30_000, everyMs: 4 * 3_600_000 };

const NODE_TIMERS: UpdaterTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms).unref(),
  setInterval: (callback, ms) => setInterval(callback, ms).unref(),
  clear: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

export interface UpdaterDeps {
  /** Null = this copy does not update itself; every call is then a quiet no-op. */
  engine: UpdateEngine | null;
  currentVersion: string;
  /** Pushes every state change to the renderer. */
  emit(state: UpdateState): void;
  /** File names of open documents whose edits are not on disk. */
  unsavedDocuments(): string[];
  log: UpdateLog;
  timers?: UpdaterTimers;
  schedule?: UpdateSchedule;
}

function toRelease(found: EngineRelease): UpdateRelease {
  return { version: displayVersion(found.version), notes: releaseNoteLines(found.releaseNotes) };
}

export class UpdaterService {
  private state: UpdateState = { status: 'idle' };
  private inFlight: Promise<UpdateCheckOutcome> | null = null;
  private readonly handles: unknown[] = [];

  constructor(private readonly deps: UpdaterDeps) {}

  getState(): UpdateState {
    return this.state;
  }

  /** Arms the quiet schedule. Does nothing at all when there is no engine. */
  start(): void {
    if (this.deps.engine === null || this.handles.length > 0) return;
    const timers = this.deps.timers ?? NODE_TIMERS;
    const { firstCheckMs, everyMs } = this.deps.schedule ?? DEFAULT_SCHEDULE;
    this.handles.push(timers.setTimeout(() => this.scheduledCheck(), firstCheckMs));
    this.handles.push(timers.setInterval(() => this.scheduledCheck(), everyMs));
  }

  stop(): void {
    const timers = this.deps.timers ?? NODE_TIMERS;
    for (const handle of this.handles.splice(0)) timers.clear(handle);
  }

  /** Asks the release server now. Resolves, never rejects: offline is an outcome. */
  check(): Promise<UpdateCheckOutcome> {
    const { engine } = this.deps;
    if (engine === null) return Promise.resolve('inactive');
    // An update already downloading or downloaded is the answer to "is there one?".
    if (this.isBusy()) return Promise.resolve('available');
    this.inFlight ??= this.runCheck(engine).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /** "Update now" (and "Try again"): downloads the release the last check found. */
  async download(): Promise<void> {
    const { engine } = this.deps;
    const current = this.state;
    if (engine === null || (current.status !== 'available' && current.status !== 'error')) return;
    const { release } = current;
    this.set({ status: 'downloading', release, percent: 0 });
    try {
      await engine.download((percent) => this.progress(release, percent));
      this.deps.log.info(`Downloaded ${release.version}; waiting for the attorney to restart.`);
      this.set({ status: 'ready', release });
    } catch (error) {
      this.deps.log.warn(`Download of ${release.version} failed: ${describeError(error)}`);
      this.set({ status: 'error', release, message: downloadFailureText(error) });
    }
  }

  /** "Restart and install". Refuses while any document has unsaved changes. */
  install(): UpdateInstallOutcome {
    const { engine } = this.deps;
    const current = this.state;
    if (engine === null || current.status !== 'ready') return { outcome: 'not-ready' };
    const fileNames = this.deps.unsavedDocuments();
    if (fileNames.length > 0) return { outcome: 'unsaved', fileNames };
    try {
      this.deps.log.info(`Installing ${current.release.version}: handing over to the installer.`);
      engine.install((error) => this.installFailed(current.release, error));
      return { outcome: 'restarting' };
    } catch (error) {
      this.installFailed(current.release, error);
      return { outcome: 'failed', message: INSTALL_FAILURE_TEXT };
    }
  }

  private installFailed(release: UpdateRelease, error: unknown): void {
    this.deps.log.error(`Could not start the installer: ${describeError(error)}`);
    this.set({ status: 'error', release, message: INSTALL_FAILURE_TEXT });
  }

  /** A timed check never disturbs a download, a finished download, or an error on show. */
  private scheduledCheck(): void {
    if (this.state.status === 'idle' || this.state.status === 'available') void this.check();
  }

  private async runCheck(engine: UpdateEngine): Promise<UpdateCheckOutcome> {
    const before = this.state;
    if (before.status === 'idle') this.set({ status: 'checking' });
    try {
      return this.settle(await engine.check());
    } catch (error) {
      this.deps.log.warn(`Update check failed (nothing shown): ${describeError(error)}`);
      if (!this.isBusy()) this.set(before);
      return 'failed';
    }
  }

  private settle(found: EngineRelease | null): UpdateCheckOutcome {
    // The attorney may have pressed "Update now" while this check was out.
    if (this.isBusy()) return 'available';
    if (found === null || !isNewerVersion(found.version, this.deps.currentVersion)) {
      if (found !== null) this.deps.log.warn(`Feed offered ${found.version}; not newer, ignored.`);
      this.set({ status: 'idle' });
      return 'up-to-date';
    }
    this.set({ status: 'available', release: toRelease(found) });
    return 'available';
  }

  private progress(release: UpdateRelease, percent: number): void {
    if (this.state.status !== 'downloading') return;
    const whole = Math.min(100, Math.max(0, Math.floor(Number.isFinite(percent) ? percent : 0)));
    if (whole === this.state.percent) return;
    this.set({ status: 'downloading', release, percent: whole });
  }

  private isBusy(): boolean {
    return this.state.status === 'downloading' || this.state.status === 'ready';
  }

  private set(next: UpdateState): void {
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;
    this.state = next;
    this.deps.emit(next);
  }
}
