/**
 * "Open Stamps & Marks on THIS tab" from outside the panel: the All tools list
 * and the quick-tools bar name the job (exhibit stamps, a signature), not the
 * panel that happens to hold it. Numbered like the text-tool requests, so a
 * panel that mounts after the request still answers it exactly once.
 */

import { create } from 'zustand';
import { useAppStore } from '@renderer/app/store';

export type StampsTabId = 'exhibit' | 'watermark' | 'numbers' | 'signature' | 'text';

/** The id the Stamps & Marks panel is registered under in the tool registry. */
const STAMPS_TOOL_ID = 'stamps';

interface TabRequestState {
  /** Bumped on every request; 0 means none has been made. */
  seq: number;
  tab: StampsTabId;
  /** The tab on screen, for pressed states elsewhere; null while the panel is shut. */
  showing: StampsTabId | null;
  noteShowing(tab: StampsTabId | null): void;
}

export const useStampsTabRequest = create<TabRequestState>((set) => ({
  seq: 0,
  tab: 'exhibit',
  showing: null,
  noteShowing: (tab) => set({ showing: tab }),
}));

/** Opens Stamps & Marks on `tab`; asking for the tab already showing shuts the panel. */
export function openStampsTab(tab: StampsTabId): void {
  const app = useAppStore.getState();
  const { showing } = useStampsTabRequest.getState();
  if (app.activeToolId === STAMPS_TOOL_ID && showing === tab) {
    app.setActiveTool(null);
    return;
  }
  useStampsTabRequest.setState((state) => ({ seq: state.seq + 1, tab }));
  app.setActiveTool(STAMPS_TOOL_ID);
}
