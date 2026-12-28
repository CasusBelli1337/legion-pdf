import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '../store';
import {
  backToAllTools,
  closeToolsPane,
  readRailPanel,
  toggleAllTools,
  toggleQuickCustomize,
  useLayoutStore,
} from './layout-store';

function fakeStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    clear: () => data.clear(),
    key: () => null,
    get length() {
      return data.size;
    },
  };
}

describe('the side panel the right strip opens on', () => {
  it('is shut the first time the app runs, so a short document has the window', () => {
    expect(readRailPanel(fakeStorage())).toBeNull();
    expect(readRailPanel(null)).toBeNull();
  });

  it('comes back as the attorney left it', () => {
    expect(readRailPanel(fakeStorage({ 'legion-pdf.rail-panel': 'bookmarks' }))).toBe('bookmarks');
    expect(readRailPanel(fakeStorage({ 'legion-pdf.rail-panel': 'closed' }))).toBeNull();
  });

  it('treats a value it does not know as shut rather than guessing', () => {
    expect(readRailPanel(fakeStorage({ 'legion-pdf.rail-panel': 'layers' }))).toBeNull();
  });

  it('shuts when the icon of the open panel is pressed again', () => {
    const { toggleRailPanel } = useLayoutStore.getState();
    toggleRailPanel('pages');
    expect(useLayoutStore.getState().railPanel).toBe('pages');
    toggleRailPanel('comments');
    expect(useLayoutStore.getState().railPanel).toBe('comments');
    toggleRailPanel('comments');
    expect(useLayoutStore.getState().railPanel).toBeNull();
  });
});

describe('the All tools pane', () => {
  beforeEach(() => closeToolsPane());

  it('opens on the list and shuts on the second press', () => {
    toggleAllTools();
    expect(useLayoutStore.getState().isToolListOpen).toBe(true);
    toggleAllTools();
    expect(useLayoutStore.getState().isToolListOpen).toBe(false);
  });

  it('goes from an open tool back to the list, leaving no panel behind', () => {
    useAppStore.getState().setActiveTool('redact');
    toggleAllTools();
    expect(useAppStore.getState().activeToolId).toBeNull();
    expect(useLayoutStore.getState().isToolListOpen).toBe(true);
    toggleAllTools();
    expect(useLayoutStore.getState().isToolListOpen).toBe(false);
  });

  it('goes back from a tool to the list it was picked from', () => {
    useAppStore.getState().setActiveTool('bates');
    backToAllTools();
    expect(useAppStore.getState().activeToolId).toBeNull();
    expect(useLayoutStore.getState().isToolListOpen).toBe(true);
  });
});

describe('the quick-tools customise panel', () => {
  beforeEach(() => closeToolsPane());

  const customizing = (): boolean => useLayoutStore.getState().isQuickCustomizing;

  it('opens in the left pane in place of an open tool, and shuts on the second press', () => {
    useAppStore.getState().setActiveTool('bates');
    toggleQuickCustomize();
    expect(useAppStore.getState().activeToolId).toBeNull();
    expect(customizing()).toBe(true);
    toggleQuickCustomize();
    expect(customizing()).toBe(false);
    expect(useLayoutStore.getState().isToolListOpen).toBe(false);
  });

  it('gives way to a tool opened from elsewhere, for good', () => {
    toggleQuickCustomize();
    useAppStore.getState().setActiveTool('redact');
    expect(customizing()).toBe(false);
    useAppStore.getState().setActiveTool(null);
    expect(customizing()).toBe(false);
  });

  it('goes to the All tools list from the toolbar button or the back arrow', () => {
    toggleQuickCustomize();
    toggleAllTools();
    expect(customizing()).toBe(false);
    expect(useLayoutStore.getState().isToolListOpen).toBe(true);
    toggleQuickCustomize();
    backToAllTools();
    expect(customizing()).toBe(false);
    expect(useLayoutStore.getState().isToolListOpen).toBe(true);
  });
});
