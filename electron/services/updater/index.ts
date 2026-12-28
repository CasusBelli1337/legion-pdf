/**
 * Builds the app's one UpdaterService from Electron's facts. Kept apart from
 * the service so the state machine stays Electron-free and testable.
 */

import type { UpdateState } from '@shared/types';
import { devOverride } from '../dev-overrides';
import { DEV_FEED_VARIABLE, planEngine } from './engine';
import type { EnginePlan, UpdateEngine, UpdateLog } from './engine';
import { createEngine } from './electron-engine';
import { describeError } from './failure-text';
import { clearInstalledUpdateSoon, installNotePath } from './installed-cleanup';
import { fileUpdateLog } from './update-log';
import { UpdaterService } from './updater-service';

export { UpdaterService } from './updater-service';

export interface AppUpdaterSetup {
  isPackaged: boolean;
  version: string;
  userDataDir: string;
  emit(state: UpdateState): void;
  unsavedDocuments(): string[];
}

function safeEngine(plan: EnginePlan, userDataDir: string, log: UpdateLog): UpdateEngine | null {
  try {
    return createEngine(plan, userDataDir, log);
  } catch (error) {
    // An updater that cannot start is the same as no updater: silent, logged.
    log.error(`Updater could not start: ${describeError(error)}`);
    return null;
  }
}

export function createAppUpdater(setup: AppUpdaterSetup): UpdaterService {
  const plan = planEngine({
    isPackaged: setup.isPackaged,
    platform: process.platform,
    devFeedUrl: devOverride(DEV_FEED_VARIABLE),
  });
  // Off means off: no log file, no timers, no network.
  const log = fileUpdateLog(setup.userDataDir);
  const engine = plan.kind === 'off' ? null : safeEngine(plan, setup.userDataDir, log);
  if (engine !== null) {
    const feed = plan.kind === 'dev-feed' ? `test feed ${plan.url}` : 'GitHub Releases';
    log.info(`Legion PDF ${setup.version} checks for updates on ${feed}.`);
    // The installer of an update that is now running has done its job.
    clearInstalledUpdateSoon(installNotePath(setup.userDataDir), setup.version, log, (run, ms) =>
      setTimeout(run, ms).unref()
    );
  }
  return new UpdaterService({
    engine,
    currentVersion: setup.version,
    emit: setup.emit,
    unsavedDocuments: setup.unsavedDocuments,
    log,
  });
}
