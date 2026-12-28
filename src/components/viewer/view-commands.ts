/**
 * The View menu's keys (Ctrl+0/1/2, zoom in and out, Ctrl+Shift+N) reach the
 * viewer through here. Zoom and the fit presets belong to the viewer instance
 * – its scroll box decides what "fit" means, and it files the zoom against the
 * tab – while the menu runs outside React. So the working pane's viewer
 * registers its controls while it is mounted, and with nothing open every
 * command quietly does nothing.
 */

import { create } from 'zustand';
import type { MenuAction } from '@shared/types';
import { isTypingTarget } from '../../app/shell/armed-tool';
import type { FitMode } from './tab-view-state';

/**
 * The keys the page and zoom controls name in their tooltips. Registered by the
 * hidden menu like every accelerator; tool-catalog.test.ts holds the two together.
 */
export const VIEW_SHORTCUTS = {
  fitPage: 'Ctrl+0',
  actualSize: 'Ctrl+1',
  fitWidth: 'Ctrl+2',
  zoomIn: 'Ctrl+Plus',
  zoomOut: 'Ctrl+-',
  goToPage: 'Ctrl+Shift+N',
} as const satisfies Partial<Record<MenuAction, string>>;

export interface ViewCommands {
  setFitMode(mode: FitMode): void;
  /** An explicit zoom, which drops any fit preset (as the zoom buttons do). */
  setZoom(zoom: number): void;
  /** Puts the keyboard back on the pages, e.g. after Esc in the find box. */
  focusPages(): void;
}

let attached: ViewCommands | null = null;

export function attachViewCommands(commands: ViewCommands): () => void {
  attached = commands;
  return () => {
    if (attached === commands) attached = null;
  };
}

/** Runs `command` against the viewer on screen; false when no document is open. */
export function withViewer(command: (viewer: ViewCommands) => void): boolean {
  if (attached === null) return false;
  command(attached);
  return true;
}

interface PageFieldRequest {
  /** Bumped by every Ctrl+Shift+N; the page box focuses itself when it moves. */
  seq: number;
}

export const usePageFieldRequest = create<PageFieldRequest>(() => ({ seq: 0 }));

/** Ctrl+Shift+N: put the cursor in the page-number box, its number selected. */
export function focusPageField(): void {
  usePageFieldRequest.setState((state) => ({ seq: state.seq + 1 }));
}

export interface PageKey {
  key: string;
  target: EventTarget | null;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  /** A panel (the page rail, a list) that used the key for itself. */
  defaultPrevented?: boolean;
}

function isPlain(event: PageKey): boolean {
  return !(event.ctrlKey || event.metaKey || event.altKey || event.shiftKey);
}

/**
 * Home and End: the first and last page – unless the key is a caret move in a
 * text box, a note or the on-page editor, where it keeps its ordinary meaning.
 */
export function pageForKey(event: PageKey, pageCount: number): number | null {
  if (pageCount < 1 || event.defaultPrevented === true || !isPlain(event)) return null;
  if (isTypingTarget(event.target)) return null;
  if (event.key === 'Home') return 1;
  if (event.key === 'End') return pageCount;
  return null;
}
