import { beforeEach, describe, expect, it, vi } from 'vitest';
// What the commands DO reaches pdf.js, the main process and the viewer; the
// table that routes each menu key is what is under test, so those stand in.
vi.mock('./document-actions', () => ({
  combineFiles: vi.fn(),
  createPdfFromFiles: vi.fn(),
  exportActive: vi.fn(),
  openDialog: vi.fn(),
  printActive: vi.fn(),
  saveActive: vi.fn(),
  saveActiveAs: vi.fn(),
}));
vi.mock('./undo-actions', () => ({ redoActive: vi.fn(), undoActive: vi.fn() }));
vi.mock('@renderer/features/update', () => ({ checkForUpdatesFromMenu: vi.fn() }));
vi.mock('./tool-actions', () => ({
  armComment: vi.fn(),
  armHighlight: vi.fn(),
  armText: vi.fn(),
  openPageAction: vi.fn(),
  openStamps: vi.fn(),
  removeHiddenInformation: vi.fn(),
  toggleTool: vi.fn(),
}));
const viewer = { setFitMode: vi.fn(), setZoom: vi.fn(), focusPages: vi.fn() };
vi.mock('../components/viewer', () => ({
  focusPageField: vi.fn(),
  withViewer: (command: (target: typeof viewer) => void) => {
    command(viewer);
    return true;
  },
}));

import { focusPageField } from '../components/viewer';
import { runMenuAction } from './menu-actions';
import { useAppStore } from './store';
import { armText, openPageAction, toggleTool } from './tool-actions';

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ activeId: 'doc-1', zoom: 1 });
});

describe("Acrobat's zoom keys", () => {
  it('Ctrl+0 fits the page, Ctrl+1 is actual size, Ctrl+2 fits the width', () => {
    runMenuAction('fitPage');
    expect(viewer.setFitMode).toHaveBeenLastCalledWith('page');
    runMenuAction('actualSize');
    expect(viewer.setZoom).toHaveBeenLastCalledWith(1);
    runMenuAction('fitWidth');
    expect(viewer.setFitMode).toHaveBeenLastCalledWith('width');
  });

  // Through the viewer, so the zoom leaves the fit preset the way the zoom
  // buttons do, instead of snapping back to "fit" on the next resize.
  it('Ctrl+Plus and Ctrl+Minus step the zoom through the viewer', () => {
    runMenuAction('zoomIn');
    expect(viewer.setZoom).toHaveBeenLastCalledWith(1.1);
    runMenuAction('zoomOut');
    expect(viewer.setZoom).toHaveBeenLastCalledWith(1);
  });

  it('Ctrl+Shift+N puts the cursor in the page box', () => {
    runMenuAction('goToPage');
    expect(focusPageField).toHaveBeenCalledTimes(1);
  });
});

describe('keys that open a tool run that tool from the All tools list', () => {
  it('Ctrl+Shift+D, I, R and Ctrl+D', () => {
    runMenuAction('deletePages');
    runMenuAction('insertPages');
    runMenuAction('rotatePages');
    expect(vi.mocked(openPageAction).mock.calls).toEqual([
      ['delete'],
      ['insert-from'],
      ['rotate-cw'],
    ]);
    runMenuAction('documentProperties');
    expect(toggleTool).toHaveBeenCalledWith('properties');
    runMenuAction('editText');
    expect(armText).toHaveBeenCalledWith('edit');
  });

  it('wait for a document, as their rows in the list do', () => {
    useAppStore.setState({ activeId: null });
    runMenuAction('deletePages');
    runMenuAction('documentProperties');
    expect(openPageAction).not.toHaveBeenCalled();
    expect(toggleTool).not.toHaveBeenCalled();
  });
});
