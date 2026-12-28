/**
 * What the All tools list and the quick-tools bar DO. Each entry there names a
 * job in the attorney's words; this file is where that job starts – a tool's
 * panel, a tab inside one, a tool armed on the page, or a one-shot operation.
 */

import { armMarkupTool, disarmMarkupTool } from '@renderer/features/markup/markup-tool';
import { requestPageAction, type PageActionId } from '@renderer/features/organize/action-request';
import { removeHiddenInformationFrom } from '@renderer/features/organize/hidden-info';
import { flattenDocumentWith } from '@renderer/features/organize/organize-actions';
import { disarmSignature } from '@renderer/features/signature/signature-arm';
import { disarmTextTool, requestTextTool } from '@renderer/features/stamps/panel-request';
import {
  openStampsTab,
  useStampsTabRequest,
  type StampsTabId,
} from '@renderer/features/stamps/tab-request';
import { requestEditText } from '@renderer/features/stamps/text-edit-request';
import { runDocumentOp } from '@renderer/features/stamps/use-stamp-runner';
import { isPageToolArmed } from './shell/one-tool';
import { useLayoutStore } from './shell/layout-store';
import { useAppStore } from './store';

/**
 * With a tool armed on the page, the button of an open panel reads as off (one
 * tool is on at a time). Pressing it goes back to that panel; shutting the panel
 * would be the opposite of what was asked.
 */
function backToOpenPanel(isOpen: boolean): boolean {
  if (!isOpen || !isPageToolArmed()) return false;
  selectTool();
  return true;
}

/** Opens a tool's panel in the left pane; asking for the open one shuts it. */
export function toggleTool(toolId: string): void {
  const app = useAppStore.getState();
  if (backToOpenPanel(app.activeToolId === toolId)) return;
  app.setActiveTool(app.activeToolId === toolId ? null : toolId);
}

export function openStamps(tab: StampsTabId): void {
  const isOpen =
    useAppStore.getState().activeToolId === 'stamps' &&
    useStampsTabRequest.getState().showing === tab;
  // The Text and Signature tabs are where their own tool is armed from.
  if (tab !== 'text' && tab !== 'signature' && backToOpenPanel(isOpen)) return;
  openStampsTab(tab);
}

/** Delete, insert or rotate pages: Organize pages, with that button ready for Enter. */
export function openPageAction(action: PageActionId): void {
  requestPageAction(action);
}

/** Puts every on-page tool away, so a click on the page is just a click again. */
export function selectTool(): void {
  disarmMarkupTool();
  disarmTextTool();
  disarmSignature();
}

/**
 * The quick bar's Select button: everything put away, the open tool's panel
 * included, so Select is the one button that reads as on afterwards. Esc
 * stays `selectTool` – it must not shut a panel the attorney is filling in.
 */
export function backToSelect(): void {
  selectTool();
  useAppStore.getState().setActiveTool(null);
}

export function armHighlight(): void {
  disarmTextTool();
  disarmSignature();
  armMarkupTool('highlight');
}

export function armComment(): void {
  disarmTextTool();
  disarmSignature();
  armMarkupTool('comment');
}

export function armText(tool: 'edit' | 'text' | 'cover'): void {
  disarmMarkupTool();
  disarmSignature();
  if (tool === 'edit') requestEditText();
  else requestTextTool(tool);
}

export function showComments(): void {
  useLayoutStore.getState().openRailPanel('comments');
}

/**
 * Shows what was found as a checklist in a strip above the page, then removes
 * the ticked items in one step through the shared document-op path, so the
 * footer carries the receipt and one Undo takes it all back.
 */
export function removeHiddenInformation(): void {
  const docId = useAppStore.getState().activeId;
  if (docId === null) return;
  void removeHiddenInformationFrom(docId, (work) =>
    runDocumentOp(docId, 'Removing hidden information', work)
  );
}

/**
 * Flatten straight from All tools, through the shared document-op path: the
 * footer carries the receipt (which says what was removed rather than
 * flattened) and one Undo takes it all back.
 */
export function flattenMarkups(): void {
  const docId = useAppStore.getState().activeId;
  if (docId === null) return;
  void flattenDocumentWith(docId, (work) => runDocumentOp(docId, 'Flattening markups', work));
}
