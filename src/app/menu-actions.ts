/**
 * Menu action → shell behaviour. A lookup table, not an if-chain: adding a
 * menu item means adding a MenuAction and one entry here.
 *
 * A menu key that opens a tool runs that tool's All tools entry, so the key,
 * the list row and the find box can never do three different things.
 */

import type { MenuAction } from '@shared/types';
import { focusPageField, withViewer } from '../components/viewer';
import {
  closeDocument,
  combineFiles,
  createPdfFromFiles,
  exportActive,
  openDialog,
  printActive,
  saveActive,
  saveActiveAs,
} from './document-actions';
import { redoActive, undoActive } from './undo-actions';
import { openAbout } from '@renderer/features/about/about-actions';
import { openFeedback } from '@renderer/features/feedback/feedback-actions';
import { checkForUpdatesFromMenu } from '@renderer/features/update';
import { toolForMenuAction } from './tool-catalog';
import { useAppStore } from './store';

/** The tool behind a shortcut; tools that need a document wait for one, as their row does. */
function runTool(action: MenuAction): void {
  const tool = toolForMenuAction(action);
  if (tool === undefined) return;
  if (tool.needsDocument && useAppStore.getState().activeId === null) return;
  tool.run();
}

/**
 * Ctrl+Plus and Ctrl+Minus step the zoom like the zoom buttons do: off any fit
 * preset, so the next window resize does not snap the page back to "fit".
 */
function nudgeZoom(direction: 1 | -1): void {
  const store = useAppStore.getState();
  store.nudgeZoom(direction);
  withViewer((viewer) => viewer.setZoom(useAppStore.getState().zoom));
}

/** Ctrl+W (Command-W on a Mac): the tab in front, or with nothing open the window (and with it the app). */
function closeTabOrWindow(): void {
  const { activeId } = useAppStore.getState();
  if (activeId === null) window.librarius.app.closeWindow();
  else void closeDocument(activeId);
}

export const MENU_ACTIONS: Record<MenuAction, () => void> = {
  open: () => void openDialog(),
  createPdf: () => void createPdfFromFiles(),
  combineFiles: () => combineFiles(),
  save: () => void saveActive(),
  saveAs: () => void saveActiveAs(),
  exportAs: () => exportActive(),
  print: () => void printActive(),
  closeTab: () => closeTabOrWindow(),
  undo: () => void undoActive(),
  redo: () => void redoActive(),
  editText: () => runTool('editText'),
  zoomIn: () => nudgeZoom(1),
  zoomOut: () => nudgeZoom(-1),
  fitPage: () => withViewer((viewer) => viewer.setFitMode('page')),
  actualSize: () => withViewer((viewer) => viewer.setZoom(1)),
  fitWidth: () => withViewer((viewer) => viewer.setFitMode('width')),
  goToPage: () => focusPageField(),
  deletePages: () => runTool('deletePages'),
  insertPages: () => runTool('insertPages'),
  rotatePages: () => runTool('rotatePages'),
  documentProperties: () => runTool('documentProperties'),
  splitView: () => useAppStore.getState().toggleSplit(),
  about: () => openAbout(),
  checkForUpdates: () => void checkForUpdatesFromMenu(),
  sendFeedback: () => openFeedback(),
};

export function runMenuAction(action: MenuAction): void {
  MENU_ACTIONS[action]();
}
