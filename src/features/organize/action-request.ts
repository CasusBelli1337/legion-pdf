/**
 * "Open Organize pages with THIS button ready." Ctrl+Shift+D, I and R are
 * Acrobat's delete, insert and rotate keys. Each opens the panel – the page on
 * screen already selected – and puts the keyboard on the matching button, so
 * Enter does the job and no key deletes a page on its own. Numbered like the
 * stamps tab requests, so a panel that mounts after the request still answers
 * it, and answers it once.
 */

import { create } from 'zustand';
import { useAppStore } from '@renderer/app/store';

/** The Organize pages buttons a shortcut can land on (ids from panel-actions.ts). */
export type PageActionId = 'delete' | 'insert-from' | 'rotate-cw';

/** The id the Organize pages panel is registered under in the tool registry. */
const ORGANIZE_TOOL_ID = 'organize';

interface ActionRequestState {
  /** Bumped on every request; 0 means none has been made. */
  seq: number;
  action: PageActionId | null;
  /** The last request a button took the focus for. */
  answered: number;
  answer(seq: number): void;
}

export const useOrganizeActionRequest = create<ActionRequestState>((set) => ({
  seq: 0,
  action: null,
  answered: 0,
  answer: (seq) => set((state) => ({ answered: Math.max(state.answered, seq) })),
}));

/** Opens Organize pages (never shuts it) and readies the `action` button. */
export function requestPageAction(action: PageActionId): void {
  useOrganizeActionRequest.setState((state) => ({ seq: state.seq + 1, action }));
  useAppStore.getState().setActiveTool(ORGANIZE_TOOL_ID);
}

/** The request `actionId` still owes an answer to, or 0 when there is none. */
export function pendingRequestFor(
  state: Pick<ActionRequestState, 'seq' | 'action' | 'answered'>,
  actionId: string
): number {
  return state.action === actionId && state.seq > state.answered ? state.seq : 0;
}
