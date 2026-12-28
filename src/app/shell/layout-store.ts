/**
 * Which pieces of the window are open: the All tools list on the left, the
 * panel beside the right-hand strip, and the find bar. Kept apart from the
 * document store because none of it is about a document – it is how the
 * attorney has arranged the window, and it should come back the way they left
 * it (UI golden rule 4).
 *
 * The left pane shows ONE thing: the open tool's panel when a tool is open
 * (`activeToolId` in the app store, where every lane already reads it), else
 * the quick-tools customise panel when the bar's "…" asked for it, else the All
 * tools list when that has been asked for. Every panel opens in that one place,
 * so the attorney's eye always goes to the same spot, and the bar it changes
 * sits right beside it.
 */

import { create } from 'zustand';
import { useAppStore } from '../store';

export type RailPanel = 'pages' | 'bookmarks' | 'comments';

const RAIL_KEY = 'legion-pdf.rail-panel';
const RAIL_PANELS: readonly RailPanel[] = ['pages', 'bookmarks', 'comments'];
/** What the key holds when the attorney has shut the panel on purpose. */
const CLOSED = 'closed';

function storage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

/**
 * The panel the right strip opens on. Shut by default, as in Acrobat: a
 * two-page letter does not need a column of thumbnails beside it.
 */
export function readRailPanel(store: Storage | null): RailPanel | null {
  try {
    const raw = store?.getItem(RAIL_KEY) ?? CLOSED;
    return RAIL_PANELS.find((panel) => panel === raw) ?? null;
  } catch {
    return null;
  }
}

function writeRailPanel(store: Storage | null, panel: RailPanel | null): void {
  try {
    store?.setItem(RAIL_KEY, panel ?? CLOSED);
  } catch {
    // Blocked storage must not stop a panel from opening.
  }
}

interface LayoutState {
  isToolListOpen: boolean;
  /** The quick-tools customise panel is the pane's face (unless a tool is open). */
  isQuickCustomizing: boolean;
  railPanel: RailPanel | null;
  isFindOpen: boolean;
  setToolListOpen(open: boolean): void;
  setQuickCustomizing(open: boolean): void;
  /** Opens `panel`, or shuts the rail when that panel is the one showing. */
  toggleRailPanel(panel: RailPanel): void;
  openRailPanel(panel: RailPanel): void;
  closeRail(): void;
  setFindOpen(open: boolean): void;
}

export const useLayoutStore = create<LayoutState>((set) => {
  const setRail = (panel: RailPanel | null): void => {
    writeRailPanel(storage(), panel);
    set({ railPanel: panel });
  };
  return {
    isToolListOpen: false,
    isQuickCustomizing: false,
    railPanel: readRailPanel(storage()),
    isFindOpen: false,
    setToolListOpen: (open) => set({ isToolListOpen: open }),
    setQuickCustomizing: (open) => set({ isQuickCustomizing: open }),
    toggleRailPanel: (panel) =>
      setRail(useLayoutStore.getState().railPanel === panel ? null : panel),
    openRailPanel: (panel) => setRail(panel),
    closeRail: () => setRail(null),
    setFindOpen: (open) => set({ isFindOpen: open }),
  };
});

// Opening a tool puts the customise panel away for good, so shutting that tool
// later goes back to the list rather than to a panel the attorney left behind.
useAppStore.subscribe((state, previous) => {
  if (state.activeToolId !== null && previous.activeToolId === null) {
    useLayoutStore.getState().setQuickCustomizing(false);
  }
});

/** True while the left pane is on screen, whichever of its faces it shows. */
export function useIsToolsPaneOpen(): boolean {
  const isListOpen = useLayoutStore((state) => state.isToolListOpen || state.isQuickCustomizing);
  const hasTool = useAppStore((state) => state.activeToolId !== null);
  return isListOpen || hasTool;
}

/** True while the pane shows the quick-tools customise panel. */
export function useIsQuickCustomizing(): boolean {
  const customizing = useLayoutStore((state) => state.isQuickCustomizing);
  const hasTool = useAppStore((state) => state.activeToolId !== null);
  return customizing && !hasTool;
}

/** The quick-tools bar's "…": the customise panel in the left pane, or shut it again. */
export function toggleQuickCustomize(): void {
  const layout = useLayoutStore.getState();
  const showing = layout.isQuickCustomizing && useAppStore.getState().activeToolId === null;
  if (showing) {
    closeToolsPane();
    return;
  }
  useAppStore.getState().setActiveTool(null);
  layout.setQuickCustomizing(true);
}

/**
 * The "All tools" button: from a tool's panel, back to the list (the button is
 * not lit there, so a press means "show me the tools", as in Acrobat); from the
 * list, shut the pane; from nothing, show the list.
 */
export function toggleAllTools(): void {
  const layout = useLayoutStore.getState();
  if (useAppStore.getState().activeToolId !== null || layout.isQuickCustomizing) {
    backToAllTools();
    return;
  }
  if (layout.isToolListOpen) {
    closeToolsPane();
    return;
  }
  layout.setToolListOpen(true);
}

/** From a tool's panel back to the list it was picked from. */
export function backToAllTools(): void {
  useLayoutStore.setState({ isToolListOpen: true, isQuickCustomizing: false });
  useAppStore.getState().setActiveTool(null);
}

export function closeToolsPane(): void {
  useLayoutStore.setState({ isToolListOpen: false, isQuickCustomizing: false });
  useAppStore.getState().setActiveTool(null);
}

/** F4: shut the side panel if one is open, else open the Pages panel. */
export function toggleSidePanel(): void {
  const { railPanel, closeRail, openRailPanel } = useLayoutStore.getState();
  if (railPanel === null) openRailPanel('pages');
  else closeRail();
}
