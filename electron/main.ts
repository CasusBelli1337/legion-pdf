/**
 * Main process entry: one window, the byte store, the IPC surface, the menu.
 * Business logic lives in core/; this file only wires things together.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { BrowserWindow, app, dialog, screen, session, shell } from 'electron';
import { capParserStreams } from '@core/streams/parser-streams';
import { IPC } from '@shared/ipc';
import type { ProgressChannel } from '@shared/ipc';
import { PRODUCT_NAME } from '@shared/product';
import type {
  LayoutRequest,
  MenuAction,
  OpenFilesEvent,
  ProgressEvent,
  RasterRequest,
} from '@shared/types';
import { endWithTheWindow, receiveFiles } from './app-lifecycle';
import { devOverride } from './services/dev-overrides';
import { DocStore } from './services/doc-store';
import { MainLayoutBridge } from './services/layout-bridge';
import {
  WRITE_JOURNAL_FILE,
  guardEverySession,
  keepDevToolsShut,
  refuseUnsafeLaunch,
  securePreferences,
  startWriteJournal,
} from './services/launch-hardening';
import { installNavigationGuard } from './services/navigation-guard';
import { OpenFilesRelay, launchIntentFromArgv } from './services/open-files';
import { pathGrants } from './services/path-grants';
import { quietSession } from './services/quiet-engine';
import { MainRasterBridge } from './services/raster-bridge';
import { sweepStaleTempFolders } from './services/temp-sweep';
import { registerIpcHandlers } from './ipc';
import { withGrants } from './ipc/guard';
import { installAppMenu } from './menu';
import { installUnsavedGuard } from './unsaved-guard';
import { windowSizeFor } from './window-size';

const isDevelopment = !app.isPackaged;
const rendererDevUrl = devOverride('ELECTRON_RENDERER_URL');

let mainWindow: BrowserWindow | null = null;

/** Files the system hands us — at launch, and from every later double-click. */
const openFiles = new OpenFilesRelay();

function getWindow(): BrowserWindow | null {
  return mainWindow !== null && !mainWindow.isDestroyed() ? mainWindow : null;
}

/**
 * The Legion "L" for the dev window's title bar and taskbar entry. A packaged
 * Windows build takes its icon from the .exe that electron-builder stamps, so
 * this only matters while developing — hence "missing is fine".
 */
function appIconPath(): string | undefined {
  const candidate = join(import.meta.dirname, '../../build/icon.png');
  return existsSync(candidate) ? candidate : undefined;
}

function send(channel: string, payload: unknown): void {
  getWindow()?.webContents.send(channel, payload);
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    ...windowSizeFor(screen.getPrimaryDisplay().workAreaSize),
    // The flash before the renderer paints. Light is the default theme, so
    // white is the right guess; a dark-theme user sees one white frame.
    backgroundColor: '#FFFFFF',
    show: false,
    title: PRODUCT_NAME,
    icon: appIconPath(),
    // The menu itself stays installed — every accelerator (Ctrl+O/S/P/Z/Y/F)
    // fires from it. Only the BAR is hidden: its File/Edit/View items are on
    // the app's own toolbar now, and two rows of the same commands is exactly
    // the double chrome this window is meant to be rid of. (On a Mac the menu
    // is the system's own bar at the top of the screen.) Deliberately NOT
    // autoHideMenuBar — that mode re-reveals the bar on every Alt press
    // (QA finding F-01); setMenuBarVisibility(false) below hides it for good.
    webPreferences: {
      ...securePreferences(app.isPackaged),
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      spellcheck: false,
      // pdfjs draws on animation frames, which Chromium stops in a minimized or
      // covered window. The OCR, redaction and export runs that draw their pages
      // here would then time out as soon as the attorney looked at something else.
      backgroundThrottling: false,
    },
  });

  window.setMenuBarVisibility(false);

  window.once('ready-to-show', () => window.show());
  window.on('closed', () => {
    mainWindow = null;
    openFiles.suspend();
  });

  // The renderer subscribes while its entry module runs, which is before the
  // page's load event — so by did-finish-load a queued double-click is safe to
  // hand over. A reload re-arms the same relay.
  window.webContents.on('did-finish-load', () => {
    openFiles.ready(announceOpenFiles);
  });

  void window.loadURL(appUrl());
  return window;
}

/**
 * Files the OS handed the app are main's own knowledge, so each becomes a
 * source grant, and the grants travel with the event that first names them.
 */
function announceOpenFiles(event: OpenFilesEvent): void {
  for (const path of event.paths) pathGrants.grantSource(path);
  send(IPC.app.openFiles, withGrants(event));
}

/** The one page this window may show: the dev server, or the built index.html. */
function appUrl(): string {
  if (isDevelopment && rendererDevUrl !== undefined) return rendererDevUrl;
  return pathToFileURL(join(import.meta.dirname, '../renderer/index.html')).href;
}

/**
 * Every web contents, the main window's and any later one, is held to the app
 * page; web links leave through `shell.openExternal` only after
 * `navigation-guard.ts` has said they are http(s).
 */
function installWindowGuards(): void {
  guardEverySession(app, session.defaultSession);
  // Every session's spell checker is also switched off as it is made (the
  // `session-created` hook in start(), before ready); this catches the default
  // session again in case it was made before the hook (quiet-engine.ts).
  quietSession(session.defaultSession);
  app.on('web-contents-created', (_event, contents) => {
    keepDevToolsShut(contents, app.isPackaged);
    // Only the attorney's own clicks send a link to the browser. A hidden
    // conversion window printing someone else's .html is held in place, and a
    // redirect in that file never reaches the browser.
    installNavigationGuard(contents, appUrl(), (url) => {
      if (getWindow()?.webContents === contents) void shell.openExternal(url);
    });
  });
}

function bootstrap(): void {
  // Before the first file is read: pdf-lib's own unpacking gets the same size ceiling as ours.
  capParserStreams();
  const store = new DocStore({
    recentFilePath: join(app.getPath('userData'), 'recent-files.json'),
    onPagesMoved: (docId, move) => send(IPC.file.pagesMoved, { docId, move }),
  });
  const rasterBridge = new MainRasterBridge(getWindow);
  const layoutBridge = new MainLayoutBridge(getWindow);

  registerIpcHandlers({
    store,
    getWindow,
    emitProgress: (channel: ProgressChannel, event: ProgressEvent) => send(channel, event),
    requestRaster: (request: Omit<RasterRequest, 'requestId'>) => rasterBridge.request(request),
    requestLayout: (request: Omit<LayoutRequest, 'requestId'>) => layoutBridge.request(request),
  });

  installAppMenu((action: MenuAction) => send(IPC.app.menu, action), isDevelopment);
  installWindowGuards();
  // Before the window exists: the guard attaches to `browser-window-created`.
  installUnsavedGuard(store, getWindow);
  mainWindow = createWindow();
  openFiles.offer(launchIntentFromArgv(process.argv, process.cwd()));
}

/** A second launch belongs to the window that is already open. */
function focusMainWindow(): void {
  const window = getWindow();
  if (window === null) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

/**
 * One instance, always. Double-clicking a second PDF in Explorer must open a
 * tab in the running app — a second copy of the editor would fight the first
 * over the same files, and the attorney would lose track of which window holds
 * the unsaved work.
 */
function start(): void {
  if (refuseUnsafeLaunch(app, (title, message) => dialog.showErrorBox(title, message))) return;
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  // Before ready, so the default session is caught as it is made, ahead of
  // its spell checker's first word-list download (quiet-engine.ts).
  app.on('session-created', quietSession);

  receiveFiles(app, { offer: (launch) => openFiles.offer(launch), focus: focusMainWindow });
  endWithTheWindow(app, focusMainWindow);

  void app.whenReady().then(() => {
    bootstrap();
    // A save that was killed mid-write on an earlier run: its temp file goes, by journal only.
    void startWriteJournal(join(app.getPath('userData'), WRITE_JOURNAL_FILE));
    // Working folders a crashed run left behind (page pictures of a document).
    void sweepStaleTempFolders([app.getPath('temp'), tmpdir()]);
  });
}

start();
