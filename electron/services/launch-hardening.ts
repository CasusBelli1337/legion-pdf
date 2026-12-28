/**
 * The settings that decide what a web page inside this app can reach, kept out
 * of `main.ts` so each one can be tested without starting Electron.
 *
 * The threat is a PDF that takes over the page that draws it. These settings
 * are what stand between that page and the computer: no Node in the page, the
 * OS sandbox on, no embedded browser tags, no developer tools in an installed
 * copy, and no permission (camera, location, devices) for any session. And an
 * installed copy refuses to start with a command-line switch that would let
 * another program drive it or weaken those settings.
 */

import { platformWords } from '@shared/platform';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { App, Session, WebContents, WebPreferences } from 'electron';
import { installPermissionGuard, isAllowedPermission } from './navigation-guard';
import { cleanOrphanedWrites } from './orphaned-writes';
import { configureWriteJournal } from './write-journal';

/** The security half of the app window's `webPreferences`. */
export function securePreferences(isPackaged: boolean): WebPreferences {
  return {
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    // An installed copy has no developer tools at all: no menu item, no key, no API.
    devTools: !isPackaged,
  };
}

/**
 * Developer tools give whoever opens them the page's full bridge to the main
 * process. `devTools: false` already stops them; this closes them if anything
 * ever gets past it.
 */
export function keepDevToolsShut(
  contents: Pick<WebContents, 'on' | 'closeDevTools'>,
  isPackaged: boolean
): void {
  if (!isPackaged) return;
  contents.on('devtools-opened', () => contents.closeDevTools());
}

type GuardedSession = Parameters<typeof installPermissionGuard>[0];

/**
 * Every session answers permission questions from our rule, including ones
 * made later (the conversion window has its own). Only the app window's own
 * session may write to the clipboard; any other session gets nothing.
 */
export function guardEverySession(app: Pick<App, 'on'>, defaultSession: GuardedSession): void {
  installPermissionGuard(defaultSession);
  app.on('session-created', (created: Session) => {
    const own = created === defaultSession;
    installPermissionGuard(created, own ? isAllowedPermission : () => false);
  });
}

/**
 * development: not packaged (npm run dev, the QA driver). test: an installed
 * build `scripts/build-win-vm.sh --test-version` made for QA, which the release
 * script refuses to publish. release: every other installed build.
 */
export type BuildKind = 'development' | 'test' | 'release';

/**
 * The field `scripts/build-win-vm.ps1` adds to a test build's package.json, and
 * `scripts/check-packaged-app.mjs` reads back from the installer
 * (#seam:test-build-mark).
 */
export const TEST_BUILD_FIELD = 'legionPdfBuild';
export const TEST_BUILD_VALUE = 'test';

export function buildKindFrom(isPackaged: boolean, packageJson: unknown): BuildKind {
  if (!isPackaged) return 'development';
  const fields = typeof packageJson === 'object' && packageJson !== null ? packageJson : {};
  const mark = (fields as Record<string, unknown>)[TEST_BUILD_FIELD];
  return mark === TEST_BUILD_VALUE ? 'test' : 'release';
}

/** An installed copy whose package.json cannot be read counts as a release build. */
export function readBuildKind(app: Pick<App, 'isPackaged' | 'getAppPath'>): BuildKind {
  try {
    const text = readFileSync(join(app.getAppPath(), 'package.json'), 'utf8');
    return buildKindFrom(app.isPackaged, JSON.parse(text) as unknown);
  } catch {
    return buildKindFrom(app.isPackaged, null);
  }
}

/**
 * Command-line switches an installed copy will not start with. Chromium and Node
 * act on them before any of our code could undo what they do, so the only safe
 * answer is to stop. `test` marks the ones a test build keeps for Windows QA
 * (scripts/win-qa/cdp.mjs drives it over the debugging port; a net log lists
 * its requests). Node's own `--inspect` family is also switched off for good by
 * the `enableNodeCliInspectArguments: false` fuse in electron-builder.yml.
 */
const REFUSED_SWITCHES: Record<string, { why: string; test?: 'honour' }> = {
  'remote-debugging-port': { why: 'another program could drive the app', test: 'honour' },
  'remote-debugging-pipe': { why: 'another program could drive the app', test: 'honour' },
  'remote-allow-origins': { why: 'web pages could drive the app', test: 'honour' },
  'remote-debugging-address': { why: 'another computer could drive the app' },
  'remote-debugging-io-pipes': { why: 'another program could drive the app' },
  inspect: { why: 'a debugger could run code in the app' },
  'inspect-brk': { why: 'a debugger could run code in the app' },
  'inspect-port': { why: 'a debugger could run code in the app' },
  'inspect-publish-uid': { why: 'a debugger could run code in the app' },
  'log-net-log': { why: 'every address the app reaches is written to a file', test: 'honour' },
  'no-sandbox': { why: 'a hostile PDF would no longer be boxed in' },
  'disable-gpu-sandbox': { why: 'a hostile PDF would no longer be boxed in' },
  'disable-web-security': { why: 'the app loses protections that keep a hostile PDF out' },
  'disable-site-isolation-trials': { why: 'the app loses protections that keep a hostile PDF out' },
  'allow-running-insecure-content': {
    why: 'the app loses protections that keep a hostile PDF out',
  },
  'ignore-certificate-errors': { why: 'anyone on the network could read what is sent' },
  'js-flags': { why: "the app's script engine would run with settings nobody checked" },
  'renderer-cmd-prefix': { why: 'another program would be started with the app' },
  'gpu-launcher': { why: 'another program would be started with the app' },
  'utility-cmd-prefix': { why: 'another program would be started with the app' },
  'browser-subprocess-path': { why: 'another program would be started with the app' },
};

/** The switches present that this kind of build must refuse; [] lets the launch go on. */
export function refusedSwitches(kind: BuildKind, hasSwitch: (name: string) => boolean): string[] {
  if (kind === 'development') return [];
  return Object.entries(REFUSED_SWITCHES)
    .filter(([name, rule]) => !(kind === 'test' && rule.test === 'honour') && hasSwitch(name))
    .map(([name]) => name);
}

export function refusalText(switches: readonly string[]): { title: string; message: string } {
  const named = switches.map((name) => `--${name}`).join(', ');
  return {
    title: 'Legion PDF did not start',
    message:
      `Legion PDF was started with ${named}. With that setting ` +
      `${REFUSED_SWITCHES[switches[0] ?? '']?.why ?? 'the app is not safe'}, ` +
      'so it closed without opening anything.\n\n' +
      `Start Legion PDF from ${platformWords().startPlace}, or open a PDF. If this message comes back, ` +
      'the shortcut you used may have been changed: install Legion PDF again from ' +
      'github.com/CasusBelli1337/legion-pdf/releases.',
  };
}

type LaunchApp = Pick<App, 'isPackaged' | 'getAppPath' | 'exit'> & {
  commandLine: Pick<App['commandLine'], 'hasSwitch' | 'removeSwitch'>;
};

/**
 * Called before anything else at start-up (before the single-instance lock, so
 * a refused second launch hands nothing to the running window). True means
 * this process is ending. The dialog is Windows' own message box, which works
 * before `ready`; the switches are removed first so nothing that runs later in
 * start-up can read them.
 */
export function refuseUnsafeLaunch(
  app: LaunchApp,
  showErrorBox: (title: string, message: string) => void
): boolean {
  const refused = refusedSwitches(readBuildKind(app), (name) => app.commandLine.hasSwitch(name));
  if (refused.length === 0) return false;
  for (const name of refused) app.commandLine.removeSwitch(name);
  const { title, message } = refusalText(refused);
  showErrorBox(title, message);
  app.exit(1);
  return true;
}

/** The journal's file name inside the app's own data folder. */
export const WRITE_JOURNAL_FILE = 'in-flight-writes.json';

/**
 * Starts journalling saves, and removes what a killed save left beside the
 * attorney's files on an earlier run. Never throws: a clean-up that fails must
 * not stop the app from starting.
 */
export async function startWriteJournal(journalPath: string): Promise<number> {
  const journal = configureWriteJournal(journalPath);
  if (journal === null) return 0;
  return cleanOrphanedWrites(journal).catch(() => 0);
}
