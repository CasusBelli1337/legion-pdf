/**
 * The one file that touches electron-updater. It turns the library's
 * event-emitter API into the three calls the service needs, and sets the
 * switches that make the updater polite:
 *
 * - autoDownload off: a check never downloads anything by itself;
 * - autoInstallOnAppQuit off: quitting the app never installs anything;
 * - install = quitAndInstall(silent, run-after): the per-user NSIS installer
 *   runs without its wizard and reopens Legion PDF when it is done.
 *
 * On a Mac the library hands the downloaded zip to macOS's updater (Squirrel.Mac),
 * which accepts only an app signed by the same Apple team as the running one,
 * swaps it in and reopens it. It checks when the attorney presses Restart, not
 * during the download, so a refusal arrives after `install` has returned.
 *
 * The development test feed is always NsisUpdater, also on Linux, so a local
 * test runs the same download path a colleague's Windows copy does. It never
 * installs.
 */

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import electronUpdater from 'electron-updater';
import type {
  AppUpdater,
  MacUpdater as MacUpdaterType,
  NsisUpdater as NsisUpdaterType,
  ProgressInfo,
} from 'electron-updater';
import type { EnginePlan, EngineRelease, InstallerKind, UpdateEngine, UpdateLog } from './engine';
import { installNotePath, writeInstallNote, type InstallNote } from './installed-cleanup';

type OnFailure = (error: unknown) => void;
type Install = (downloaded: InstallNote | null, onFailure: OnFailure) => void;

function configure(updater: AppUpdater, log: UpdateLog): void {
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.disableWebInstaller = true;
  updater.logger = log;
}

/**
 * `install` is handed what was downloaded (version and installer folder), so
 * the release engine can leave a note for clearing the installer away once
 * that version is running (installed-cleanup.ts).
 */
function engineFor(updater: AppUpdater, install: Install): UpdateEngine {
  let found: string | null = null;
  let downloaded: InstallNote | null = null;
  return {
    check: async (): Promise<EngineRelease | null> => {
      const result = await updater.checkForUpdates();
      if (result === null || !result.isUpdateAvailable) return null;
      found = result.updateInfo.version;
      return { version: result.updateInfo.version, releaseNotes: result.updateInfo.releaseNotes };
    },
    download: async (onPercent) => {
      const listener = (info: ProgressInfo): void => onPercent(info.percent);
      updater.on('download-progress', listener);
      try {
        const files = await updater.downloadUpdate();
        const first = files[0];
        downloaded =
          found === null || first === undefined
            ? null
            : { version: found, pendingDir: dirname(first) };
      } finally {
        updater.off('download-progress', listener);
      }
    },
    install: (onFailure) => install(downloaded, onFailure),
  };
}

/** Notes the install, so the next start can clear the download away. */
function noteInstall(note: InstallNote | null, userDataDir: string, log: UpdateLog): void {
  if (note === null) return;
  try {
    writeInstallNote(installNotePath(userDataDir), note);
  } catch (error) {
    log.warn(`Could not note the install for clean-up: ${String(error)}`);
  }
}

/** Silent, and reopened afterwards: the per-user NSIS installer with no wizard. */
export function startNsisInstall(updater: Pick<NsisUpdaterType, 'quitAndInstall'>): void {
  updater.quitAndInstall(true, true);
}

/**
 * macOS's updater reports a refusal (another team's signature, an app running from a disk image)
 * as an 'error' event. Listened for from here on only: an error during a check or a download has
 * already been answered by the promise that call returned.
 */
export function startMacInstall(
  updater: Pick<MacUpdaterType, 'quitAndInstall' | 'once'>,
  onFailure: OnFailure
): void {
  updater.once('error', onFailure);
  updater.quitAndInstall();
}

const RELEASE_UPDATERS: Record<
  InstallerKind,
  () => { updater: AppUpdater; start: (onFailure: OnFailure) => void }
> = {
  nsis: () => {
    const updater = new electronUpdater.NsisUpdater();
    return { updater, start: () => startNsisInstall(updater) };
  },
  mac: () => {
    const updater = new electronUpdater.MacUpdater();
    return { updater, start: (onFailure) => startMacInstall(updater, onFailure) };
  },
};

/**
 * The test feed's settings file, written where only this copy reads it. The
 * cache folder is its own, so a test download never sits beside a real one.
 */
function writeDevConfig(url: string, userDataDir: string): string {
  const path = join(userDataDir, 'dev-app-update.yml');
  writeFileSync(
    path,
    `provider: generic\nurl: ${JSON.stringify(url)}\nupdaterCacheDirName: legion-pdf-updater-dev\n`
  );
  return path;
}

function releaseEngine(installer: InstallerKind, userDataDir: string, log: UpdateLog) {
  const { updater, start } = RELEASE_UPDATERS[installer]();
  configure(updater, log);
  return engineFor(updater, (downloaded, onFailure) => {
    noteInstall(downloaded, userDataDir, log);
    start(onFailure);
  });
}

export function createEngine(plan: EnginePlan, userDataDir: string, log: UpdateLog) {
  if (plan.kind === 'off') return null;
  if (plan.kind === 'release') return releaseEngine(plan.installer, userDataDir, log);
  const updater = new electronUpdater.NsisUpdater();
  configure(updater, log);
  updater.forceDevUpdateConfig = true;
  updater.updateConfigPath = writeDevConfig(plan.url, userDataDir);
  // A local feed has no older release to diff against; download the whole file.
  updater.disableDifferentialDownload = true;
  return engineFor(updater, () => log.info('Test feed: would close and run the installer now.'));
}
