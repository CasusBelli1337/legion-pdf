/**
 * Which quick markup tool is armed: Highlight, Comment, or neither.
 *
 * This is the contract the floating quick-tools bar calls — `armMarkupTool`
 * from a button, `useMarkupTool` to show which button is pressed — so the
 * names here do not change. Arming the tool that is already armed turns it off,
 * which is what a toggle button wants; arming the other one swaps.
 */

import { create } from 'zustand';

export type MarkupTool = 'highlight' | 'comment';
export type MarkupToolState = 'off' | MarkupTool;

export interface MarkupToolStore {
  armed: MarkupToolState;
}

export const useMarkupTool = create<MarkupToolStore>(() => ({ armed: 'off' }));

/** Arms `tool`, or turns it off when it is already the armed one. */
export function armMarkupTool(tool: MarkupTool): void {
  useMarkupTool.setState((state) => ({ armed: state.armed === tool ? 'off' : tool }));
}

export function disarmMarkupTool(): void {
  useMarkupTool.setState({ armed: 'off' });
}

/** Outside React — the keyboard handler and tests read this. */
export function armedMarkupTool(): MarkupToolState {
  return useMarkupTool.getState().armed;
}

/**
 * Highlight mode marks a selection on mouse-up, so the selection menu must not
 * open over it. (Comment mode covers the page with its click surface, so no
 * selection can start there in the first place.)
 */
export function selectionMenuSuppressed(armed: MarkupToolState): boolean {
  return armed === 'highlight';
}
