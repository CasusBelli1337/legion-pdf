/**
 * "Keep this tool on until I say stop" – Acrobat's pin, reached here by
 * double-clicking a tool. Comment normally puts itself away after one note,
 * and a signature after one placement; locked, either stays armed until Esc,
 * Select, or another tool.
 *
 * The lock lives here and nowhere else. The places that put a tool away after
 * one use ask `isToolLocked` first, and the lock lets go by itself the moment
 * its tool stops being the armed one, however that happened (Esc, Select, a
 * menu, another tool, the document closing). So a stale lock can never make a
 * later single click "sticky".
 */

import { create } from 'zustand';
import { useMarkupTool } from '@renderer/features/markup/markup-tool';
import { useSignatureArm } from '@renderer/features/signature/signature-arm';
import { usePanelRequest } from '@renderer/features/stamps/panel-request';
import { onPageToolId } from './armed-tool';

/**
 * The tools that stay armed on the page between uses. Panel tools (Redact,
 * Exhibit stamp) already stay open, and Cover and retype hands over to its own
 * editor after every box, so neither has anything to lock. A signature is
 * locked by double-clicking it in the signature panel.
 */
export const LOCKABLE_TOOLS: readonly string[] = [
  'highlight',
  'comment',
  'add-text',
  'edit-text',
  'signature',
];

export function isLockable(toolId: string): boolean {
  return LOCKABLE_TOOLS.includes(toolId);
}

interface ToolLockState {
  locked: string | null;
}

export const useToolLock = create<ToolLockState>(() => ({ locked: null }));

let stopWatching: (() => void) | null = null;

function armedOnPage(): string | null {
  return onPageToolId(
    useMarkupTool.getState().armed,
    usePanelRequest.getState().armed,
    useSignatureArm.getState().armed !== null
  );
}

export function releaseToolLock(): void {
  stopWatching?.();
  stopWatching = null;
  if (useToolLock.getState().locked !== null) useToolLock.setState({ locked: null });
}

/** Locks `toolId` on – only a lockable tool, and only while it is the armed one. */
export function lockTool(toolId: string): boolean {
  if (!isLockable(toolId) || armedOnPage() !== toolId) return false;
  releaseToolLock();
  const check = (): void => {
    if (armedOnPage() !== toolId) releaseToolLock();
  };
  const stops = [
    useMarkupTool.subscribe(check),
    usePanelRequest.subscribe(check),
    useSignatureArm.subscribe(check),
  ];
  stopWatching = () => stops.forEach((stop) => stop());
  useToolLock.setState({ locked: toolId });
  return true;
}

/** Asked by a tool's "one use is done" step before it puts itself away. */
export function isToolLocked(toolId: string): boolean {
  return useToolLock.getState().locked === toolId;
}

export function useLockedTool(): string | null {
  return useToolLock((state) => state.locked);
}

export interface LockableClick {
  onClick(event: { detail: number; shiftKey?: boolean }): void;
  onDoubleClick(): void;
}

/**
 * Click and double-click for a button that arms a tool. A single click arms at
 * once – nothing waits to see whether a second click follows. The second click
 * of a double-click is ignored (it would only toggle the tool off again), and
 * the double-click itself makes sure the tool is on and locks it.
 *
 * Every tool button uses this, lockable or not, so a double-click on Redact or
 * Remove hidden information no longer opens and shuts the panel, or runs twice.
 * From the keyboard (a click with detail 0), Shift+Enter or Shift+Space is the
 * double-click: the lock must not be a mouse-only feature.
 */
export function lockableClick(toolId: string, run: () => void, isOn: () => boolean): LockableClick {
  const keepOn = (): void => {
    if (!isLockable(toolId)) return;
    if (!isOn()) run();
    lockTool(toolId);
  };
  return {
    onClick: (event) => {
      if (event.detail === 0 && event.shiftKey === true && isLockable(toolId)) keepOn();
      else if (event.detail < 2) run();
    },
    onDoubleClick: keepOn,
  };
}
