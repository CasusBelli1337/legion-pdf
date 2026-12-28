import { describe, expect, it, vi } from 'vitest';
import {
  attachViewCommands,
  focusPageField,
  pageForKey,
  usePageFieldRequest,
  withViewer,
  type PageKey,
} from './view-commands';

const ON_PAGE = { tagName: 'DIV', isContentEditable: false } as unknown as EventTarget;
const press = (key: string, extra: Partial<PageKey> = {}): PageKey => ({
  key,
  target: ON_PAGE,
  ...extra,
});

describe('Home and End', () => {
  it('go to the first and the last page', () => {
    expect(pageForKey(press('Home'), 86)).toBe(1);
    expect(pageForKey(press('End'), 86)).toBe(86);
  });

  // In a text box, a note or the on-page editor the keys move the caret.
  it('leave a text field, a note and the editor alone', () => {
    const field = { tagName: 'INPUT' } as unknown as EventTarget;
    const note = { tagName: 'TEXTAREA' } as unknown as EventTarget;
    const editable = { tagName: 'DIV', isContentEditable: true } as unknown as EventTarget;
    for (const target of [field, note, editable]) {
      expect(pageForKey(press('Home', { target }), 86)).toBeNull();
      expect(pageForKey(press('End', { target }), 86)).toBeNull();
    }
  });

  it('leave a key a panel has already used, and every modified key', () => {
    expect(pageForKey(press('Home', { defaultPrevented: true }), 86)).toBeNull();
    expect(pageForKey(press('End', { ctrlKey: true }), 86)).toBeNull();
    expect(pageForKey(press('Home', { shiftKey: true }), 86)).toBeNull();
    expect(pageForKey(press('End', { altKey: true }), 86)).toBeNull();
  });

  it('mean nothing else, and nothing with no pages', () => {
    expect(pageForKey(press('PageDown'), 86)).toBeNull();
    expect(pageForKey(press('Home'), 0)).toBeNull();
  });
});

describe('the View menu reaching the viewer', () => {
  it('does nothing, and says so, while no document is open', () => {
    const command = vi.fn();
    expect(withViewer(command)).toBe(false);
    expect(command).not.toHaveBeenCalled();
  });

  it('runs against the viewer on screen, and stops when it goes', () => {
    const viewer = { setFitMode: vi.fn(), setZoom: vi.fn(), focusPages: vi.fn() };
    const detach = attachViewCommands(viewer);
    expect(withViewer((target) => target.setFitMode('page'))).toBe(true);
    expect(viewer.setFitMode).toHaveBeenCalledWith('page');
    detach();
    expect(withViewer((target) => target.setZoom(1))).toBe(false);
  });

  // A tab switch mounts the next viewer before the last one lets go.
  it('keeps the newer viewer when an older one detaches late', () => {
    const older = { setFitMode: vi.fn(), setZoom: vi.fn(), focusPages: vi.fn() };
    const newer = { setFitMode: vi.fn(), setZoom: vi.fn(), focusPages: vi.fn() };
    const detachOlder = attachViewCommands(older);
    const detachNewer = attachViewCommands(newer);
    detachOlder();
    withViewer((target) => target.setZoom(1));
    expect(newer.setZoom).toHaveBeenCalledWith(1);
    expect(older.setZoom).not.toHaveBeenCalled();
    detachNewer();
  });

  it('asks the page box to take the cursor on every Ctrl+Shift+N', () => {
    const before = usePageFieldRequest.getState().seq;
    focusPageField();
    focusPageField();
    expect(usePageFieldRequest.getState().seq).toBe(before + 2);
  });
});
