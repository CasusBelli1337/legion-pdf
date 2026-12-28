/**
 * The application menu, as data. Every item that touches a document forwards a
 * plain MenuAction to the renderer on `app:menu` — the menu holds no logic.
 *
 * Split out from menu.ts, which does the Electron half, for one reason: the
 * menu BAR is hidden (electron/main.ts) and this template is now the ONLY thing
 * registering the keyboard shortcuts. Nothing on screen would show an
 * accelerator going missing, so the template is a pure function with a test
 * over it (menu-template.test.ts) rather than something an eye has to catch.
 * The tool shortcuts shown in the All tools list come from the renderer's tool
 * catalog; src/app/tool-catalog.test.ts holds them to what is registered here.
 *
 * On a Mac the menu is on screen, at the top of it, and macOS requires the app's own
 * menu first (About, Hide, Quit) and expects a Window menu; those two exist only
 * there, and Quit moves into the first.
 *
 * Keys that must give way to a text box – Home/End (first/last page), F4, Esc,
 * Ctrl+F – are handled in the renderer instead: a menu accelerator fires
 * whatever has focus, and Home inside a text field has to move the caret.
 */

import type { MenuItemConstructorOptions } from 'electron';
import { platformId, platformKey, type PlatformId } from '@shared/platform';
import { PRODUCT_NAME } from '@shared/product';
import type { MenuAction } from '@shared/types';

export type SendAction = (action: MenuAction) => void;

function item(label: string, accelerator: string, action: MenuAction, send: SendAction) {
  return { label, accelerator, click: () => send(action) } satisfies MenuItemConstructorOptions;
}

/** A menu entry with no shortcut of its own. */
function plain(label: string, action: MenuAction, send: SendAction) {
  return { label, click: () => send(action) } satisfies MenuItemConstructorOptions;
}

const SEPARATOR: MenuItemConstructorOptions = { type: 'separator' };

/** The app's own name for a key ("Ctrl+Y"), as an accelerator this platform registers. */
function accelerator(shortcut: string, platform: PlatformId): string {
  return platformKey(shortcut, platform).replace('Ctrl', 'CmdOrCtrl');
}

/** The foot of the File menu: Close tab, then Quit except on a Mac (where Quit is in the app menu). */
function lastFileItems(send: SendAction, platform: PlatformId): MenuItemConstructorOptions[] {
  const closeTab = item('Close tab', 'CmdOrCtrl+W', 'closeTab', send);
  return platform === 'mac'
    ? [SEPARATOR, closeTab]
    : [SEPARATOR, closeTab, { role: 'quit', label: `Quit ${PRODUCT_NAME}` }];
}

function fileMenu(send: SendAction, platform: PlatformId): MenuItemConstructorOptions {
  return {
    label: '&File',
    submenu: [
      item('Open…', 'CmdOrCtrl+O', 'open', send),
      plain('Create a PDF…', 'createPdf', send),
      plain('Combine files…', 'combineFiles', send),
      { type: 'separator' },
      item('Save', 'CmdOrCtrl+S', 'save', send),
      item('Save As…', 'CmdOrCtrl+Shift+S', 'saveAs', send),
      item('Export or convert…', 'CmdOrCtrl+Shift+E', 'exportAs', send),
      { type: 'separator' },
      item('Print…', 'CmdOrCtrl+P', 'print', send),
      { type: 'separator' },
      item('Document properties', 'CmdOrCtrl+D', 'documentProperties', send),
      ...lastFileItems(send, platform),
    ],
  };
}

/**
 * Undo/Redo here are the DOCUMENT's history, not the text-field roles they
 * replace: Ctrl+Z has to step the PDF back, which is what the attorney means by
 * "undo" in a PDF editor. Typing inside a text box still gets native undo — the
 * renderer hands the keystroke back to the focused field before it touches the
 * document (see src/app/undo-actions.ts).
 */
function editMenu(send: SendAction, platform: PlatformId): MenuItemConstructorOptions {
  return {
    label: '&Edit',
    submenu: [
      item('Undo', 'CmdOrCtrl+Z', 'undo', send),
      item('Redo', accelerator('Ctrl+Y', platform), 'redo', send),
      { type: 'separator' },
      item('Edit text', 'CmdOrCtrl+E', 'editText', send),
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' },
    ],
  };
}

/** Acrobat's page keys, under Acrobat's names. */
function documentMenu(send: SendAction): MenuItemConstructorOptions {
  return {
    label: '&Document',
    submenu: [
      item('Delete pages…', 'CmdOrCtrl+Shift+D', 'deletePages', send),
      item('Insert pages…', 'CmdOrCtrl+Shift+I', 'insertPages', send),
      item('Rotate pages…', 'CmdOrCtrl+Shift+R', 'rotatePages', send),
    ],
  };
}

/**
 * Development builds only. Electron's own keys for these roles are Ctrl+R,
 * Ctrl+Shift+R and Ctrl+Shift+I – two of which are Acrobat's Rotate and Insert
 * pages – so each is given a key of its own that the document menu never uses.
 */
const DEVELOPER_ITEMS: MenuItemConstructorOptions[] = [
  { type: 'separator' },
  { role: 'reload', accelerator: 'CmdOrCtrl+R' },
  { role: 'toggleDevTools', accelerator: 'F12' },
];

/** Acrobat's zoom keys: Ctrl+0 fits the page, Ctrl+1 is actual size, Ctrl+2 fits the width. */
function viewMenu(send: SendAction, isDevelopment: boolean): MenuItemConstructorOptions {
  return {
    label: '&View',
    submenu: [
      item('Zoom in', 'CmdOrCtrl+Plus', 'zoomIn', send),
      item('Zoom out', 'CmdOrCtrl+-', 'zoomOut', send),
      item('Fit page', 'CmdOrCtrl+0', 'fitPage', send),
      item('Actual size', 'CmdOrCtrl+1', 'actualSize', send),
      item('Fit width', 'CmdOrCtrl+2', 'fitWidth', send),
      { type: 'separator' },
      item('Go to page…', 'CmdOrCtrl+Shift+N', 'goToPage', send),
      { type: 'separator' },
      item('Side by side', 'CmdOrCtrl+\\', 'splitView', send),
      { type: 'separator' },
      { role: 'togglefullscreen' },
      ...(isDevelopment ? DEVELOPER_ITEMS : []),
    ],
  };
}

/** macOS puts this menu first, under the app's own name, whatever its label says. */
function macAppMenu(send: SendAction): MenuItemConstructorOptions {
  return {
    label: PRODUCT_NAME,
    submenu: [
      { label: `About ${PRODUCT_NAME}`, click: () => send('about') },
      plain('Check for updates', 'checkForUpdates', send),
      SEPARATOR,
      { role: 'services' },
      SEPARATOR,
      { role: 'hide', label: `Hide ${PRODUCT_NAME}` },
      { role: 'hideOthers' },
      { role: 'unhide' },
      SEPARATOR,
      { role: 'quit', label: `Quit ${PRODUCT_NAME}` },
    ],
  };
}

const MAC_WINDOW_MENU: MenuItemConstructorOptions = {
  label: 'Window',
  submenu: [{ role: 'minimize' }, { role: 'zoom' }, SEPARATOR, { role: 'front' }],
};

function helpMenu(send: SendAction, version: string): MenuItemConstructorOptions {
  return {
    label: '&Help',
    submenu: [
      { label: `Version ${version}`, enabled: false },
      // Answers in the status footer ("Legion PDF is up to date"); never a dialog.
      plain('Check for updates', 'checkForUpdates', send),
      // F8, a key nothing else in the app uses. Nothing is sent until Send is pressed on the panel.
      item('Send feedback…', 'F8', 'sendFeedback', send),
      { label: `About ${PRODUCT_NAME}`, click: () => send('about') },
    ],
  };
}

export interface MenuFacts {
  isDevelopment: boolean;
  version: string;
  platform: NodeJS.Platform;
}

/** The whole menu bar, top level down. Pure — the facts are injected by menu.ts. */
export function appMenuTemplate(
  send: SendAction,
  { isDevelopment, version, platform }: MenuFacts
): MenuItemConstructorOptions[] {
  const here = platformId(platform);
  const isMac = here === 'mac';
  return [
    ...(isMac ? [macAppMenu(send)] : []),
    fileMenu(send, here),
    editMenu(send, here),
    viewMenu(send, isDevelopment),
    documentMenu(send),
    ...(isMac ? [MAC_WINDOW_MENU] : []),
    helpMenu(send, version),
  ];
}
