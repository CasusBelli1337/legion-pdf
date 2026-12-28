/**
 * Which text tool is armed — Edit text, Add text, Cover and retype, or none —
 * and the one way to change it from anywhere: the toolbar's Edit button, the
 * Edit menu, the quick-tools bar and the Text tab of Stamps & Marks all call
 * `requestTextTool`, and all read their pressed state from here.
 *
 * The tools themselves live in `TextToolsHost`, which is mounted for as long as
 * a document is open. That is what lets Edit work with every side panel shut:
 * arming a tool changes this store and nothing else, so the dock stays as the
 * attorney left it and the document does not move.
 *
 * (The file keeps its name from when a request had to open the panel first.)
 */

import { create } from 'zustand';

/**
 * Off, drawing a box to type in, drawing a box to cover and type over, or
 * clicking a paragraph to edit the words it already has.
 */
export type TextTool = 'off' | 'text' | 'cover' | 'edit';

/** What the host is in the middle of, for whoever shows instructions. */
export interface TextToolStatus {
  /** 'block' while a paragraph is open, 'box' while a drawn box is being typed in. */
  typing: 'none' | 'block' | 'box';
  /** What the last click on the page came to, when it opened nothing. */
  note: string | null;
}

interface PanelRequestState {
  /** The tool in force. The single source for every pressed state. */
  armed: TextTool;
  /**
   * Bumped whenever somebody ASKS for a tool, as opposed to the host putting
   * one away by itself. The host abandons whatever was half-typed on each bump.
   */
  seq: number;
  status: TextToolStatus;
  /**
   * Writes the paragraph that is open for editing into the document, when one
   * is: resolves true once nothing typed is left outside the file. Null when no
   * paragraph is open. A save runs it first (`commitOpenParagraph`).
   */
  commitOpen: (() => Promise<boolean>) | null;
  /** Sets the tool without counting as a request. For the host's own use. */
  setArmed(tool: TextTool): void;
  setStatus(status: TextToolStatus): void;
  setCommitOpen(commit: (() => Promise<boolean>) | null): void;
}

const IDLE: TextToolStatus = { typing: 'none', note: null };

export const usePanelRequest = create<PanelRequestState>((set) => ({
  armed: 'off',
  seq: 0,
  status: IDLE,
  commitOpen: null,
  setArmed: (tool) => set({ armed: tool }),
  setStatus: (status) => set({ status }),
  setCommitOpen: (commitOpen) => set({ commitOpen }),
}));

/**
 * What a save does before it writes: a paragraph still open in the editor is
 * typed work that is not in the file yet. True when there was none, or it went
 * in; false when the edit was refused — the save must then not go ahead as if
 * the words on screen were saved.
 */
export async function commitOpenParagraph(): Promise<boolean> {
  const commit = usePanelRequest.getState().commitOpen;
  return commit === null ? true : commit();
}

/**
 * Arms `tool` — or, when that tool is already armed, puts it away, so a button
 * wired to this toggles like the others. Opens no panel.
 */
export function requestTextTool(tool: Exclude<TextTool, 'off'>): void {
  usePanelRequest.setState((state) => ({
    armed: state.armed === tool ? 'off' : tool,
    seq: state.seq + 1,
  }));
}

/** Puts whatever text tool is armed away. Safe to call when none is. */
export function disarmTextTool(): void {
  usePanelRequest.setState((state) =>
    state.armed === 'off' ? state : { armed: 'off', seq: state.seq + 1 }
  );
}

/** The armed text tool, for a pressed state: `useArmedTextTool() === 'edit'`. */
export function useArmedTextTool(): TextTool {
  return usePanelRequest((state) => state.armed);
}
