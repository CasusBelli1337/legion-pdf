/**
 * The seam between the updater service and electron-updater. The service only
 * ever talks to an UpdateEngine, so its state machine is tested with a fake
 * and the real library stays in one thin adapter (electron-engine.ts).
 *
 * planEngine decides whether this copy updates itself at all, from facts the
 * caller reads off Electron. It is pure so the "no feed = silent" rule is a
 * test, not a hope.
 */

/** What a check found on the release server. */
export interface EngineRelease {
  version: string;
  /** Whatever the feed carried: HTML, Markdown, a changelog list, or nothing. */
  releaseNotes?: unknown;
}

export interface UpdateEngine {
  /** The newer release, or null when the running copy is the newest. Rejects when offline. */
  check(): Promise<EngineRelease | null>;
  /** Downloads the release the last check found, reporting whole percents. */
  download(onPercent: (percent: number) => void): Promise<void>;
  /**
   * Starts the installer and quits. Only ever called once nothing is unsaved. On a Mac the system
   * checks the new app after this returns, so it can still refuse: `onFailure` says so, and the
   * app is then still open.
   */
  install(onFailure: (error: unknown) => void): void;
}

/** The lines the updater writes to its log; never shown to the attorney. */
export interface UpdateLog {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/** How an installed copy replaces itself: the NSIS installer, or macOS's own app replacement. */
export type InstallerKind = 'nsis' | 'mac';

/** The builds that update themselves. A platform with no row stays silent. */
const INSTALLERS: Partial<Record<NodeJS.Platform, InstallerKind>> = {
  win32: 'nsis',
  darwin: 'mac',
};

/**
 * - `off`: the updater does nothing, says nothing, and checks nothing.
 * - `release`: the installed app, fed from GitHub Releases (app-update.yml,
 *   written by electron-builder's `publish` block).
 * - `dev-feed`: a development copy pointed at a local test feed by
 *   LEGION_PDF_DEV_UPDATE_FEED. It downloads but never installs.
 */
export type EnginePlan =
  | { kind: 'off'; reason: string }
  | { kind: 'release'; installer: InstallerKind }
  | { kind: 'dev-feed'; url: string };

export interface EngineFacts {
  isPackaged: boolean;
  platform: NodeJS.Platform;
  /** `devOverride(DEV_FEED_VARIABLE)`: undefined in an installed build. */
  devFeedUrl: string | undefined;
}

export const DEV_FEED_VARIABLE = 'LEGION_PDF_DEV_UPDATE_FEED';

function feedUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

export function planEngine({ isPackaged, platform, devFeedUrl }: EngineFacts): EnginePlan {
  // An installed copy listens to its own release feed and to nothing else: an
  // environment variable must never be able to point it somewhere new.
  if (isPackaged) {
    const installer = INSTALLERS[platform];
    return installer === undefined
      ? { kind: 'off', reason: 'this build does not update itself' }
      : { kind: 'release', installer };
  }
  const raw = devFeedUrl?.trim() ?? '';
  if (raw === '') return { kind: 'off', reason: 'development copy with no test feed' };
  const url = feedUrl(raw);
  if (url === null) return { kind: 'off', reason: `${DEV_FEED_VARIABLE} is not an http(s) URL` };
  return { kind: 'dev-feed', url };
}
