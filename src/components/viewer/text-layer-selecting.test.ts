/**
 * The drag cover's wiring, over fake DOM objects (the suite runs in Node). The
 * behaviour itself – a drag past a line's end selecting that line and nothing
 * more – was proven in the running app on a two-column page and on pleading
 * paper; these pin the pieces that produce it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  END_OF_CONTENT_CLASS,
  SELECTING_CLASS,
  extendToNearestLine,
  guardTextSelection,
} from './text-layer-selecting';
import { releaseSelectionUnder } from './press-on-selection';

type Listener = (event: Record<string, unknown>) => void;

class FakeTarget {
  listeners = new Map<string, Listener[]>();
  addEventListener(type: string, listener: Listener, options?: { signal?: AbortSignal }): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    options?.signal?.addEventListener('abort', () => this.listeners.delete(type));
  }
  removeEventListener(type: string): void {
    this.listeners.delete(type);
  }
  fire(type: string, event: Record<string, unknown> = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

const textNode = (text: string) => ({ nodeType: 3, textContent: text });

function span(text: string, rect: [number, number, number, number], role?: string) {
  const [left, top, right, bottom] = rect;
  return {
    textContent: text,
    firstChild: textNode(text),
    getAttribute: (name: string) => (name === 'data-role' ? (role ?? null) : '0'),
    getBoundingClientRect: () => ({ left, top, right, bottom }),
  };
}

function fakeLayer(spans: ReturnType<typeof span>[], extend = vi.fn()) {
  const classes = new Set<string>();
  const children: Array<{ className: string; remove(): void }> = [];
  const layer = Object.assign(new FakeTarget(), {
    classList: {
      add: (name: string) => classes.add(name),
      remove: (name: string) => classes.delete(name),
      contains: (name: string) => classes.has(name),
    },
    children,
    append: (child: { className: string; remove(): void }) => children.push(child),
    querySelectorAll: () => spans,
    ownerDocument: {
      createElement: () => {
        const child = {
          className: '',
          remove: () => children.splice(children.indexOf(child), 1),
        };
        return child;
      },
      getSelection: () => ({ rangeCount: 1, extend }),
    },
  });
  return { layer: layer as unknown as HTMLElement & FakeTarget, classes, children, extend };
}

const doc = Object.assign(new FakeTarget(), { getSelection: () => null });
const win = new FakeTarget();

beforeEach(() => {
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('guardTextSelection', () => {
  it('adds the cover, switches it on for a drag, and off when the mouse comes up', () => {
    const { layer, classes, children } = fakeLayer([]);
    const unguard = guardTextSelection(layer);

    expect(children.map((child) => child.className)).toEqual([END_OF_CONTENT_CLASS]);
    layer.fire('mousedown');
    expect(classes.has(SELECTING_CLASS)).toBe(true);
    doc.fire('pointerup');
    expect(classes.has(SELECTING_CLASS)).toBe(false);

    unguard();
  });

  it('takes the cover and every listener away on teardown', () => {
    const { layer, children } = fakeLayer([]);
    guardTextSelection(layer)();

    expect(children).toEqual([]);
    expect(layer.listeners.size).toBe(0);
    expect(doc.listeners.size).toBe(0);
  });
});

describe('extendToNearestLine', () => {
  it('ends the selection at the end of the line the drag went past', () => {
    const line = span('time being of the essence.', [192, 391, 401, 411]);
    const { layer, extend } = fakeLayer([line]);

    expect(extendToNearestLine(layer, 520, 403)).toBe(true);
    expect(extend).toHaveBeenCalledWith(line.firstChild, 'time being of the essence.'.length);
  });

  it('never ends on a margin line number or on the blank beside it', () => {
    const number = span('3', [204, 306, 214, 326], 'line-number');
    const blank = span(' ', [214, 306, 219, 326]);
    const words = span('limited liability company.', [265, 303, 516, 327]);
    const { layer, extend } = fakeLayer([number, blank, words]);

    extendToNearestLine(layer, 150, 315);
    expect(extend).toHaveBeenCalledWith(words.firstChild, 0);
  });

  it('leaves the selection alone on a page with no words', () => {
    const { layer, extend } = fakeLayer([span('7', [0, 0, 5, 5], 'page-number')]);
    expect(extendToNearestLine(layer, 50, 50)).toBe(false);
    expect(extend).not.toHaveBeenCalled();
  });
});

/**
 * Live QA 2026-12-27, D7: a drag that started inside highlighted text selected
 * nothing, and Ctrl+C gave the old, larger passage.
 */
describe('a press on highlighted text starts a new selection', () => {
  const rect = { left: 100, top: 200, right: 400, bottom: 214 };
  const press = (over: Partial<MouseEvent>): MouseEvent =>
    ({ button: 0, shiftKey: false, detail: 1, clientX: 250, clientY: 207, ...over }) as MouseEvent;

  function selectionOver(rects: (typeof rect)[], collapsed = false, holdsCaret = false) {
    const removeAllRanges = vi.fn();
    const selection = {
      isCollapsed: collapsed,
      rangeCount: 1,
      getRangeAt: () => ({ getClientRects: () => rects, isPointInRange: () => holdsCaret }),
      removeAllRanges,
    } as unknown as Selection;
    return { selection, removeAllRanges };
  }

  it('lets the old selection go when the press lands on it', () => {
    const { selection, removeAllRanges } = selectionOver([rect]);

    expect(releaseSelectionUnder(press({}), selection)).toBe(true);
    expect(removeAllRanges).toHaveBeenCalledOnce();
  });

  // The real app: the press was a hair left of every painted rectangle, and
  // Chromium, which asks by text position, still took it for a drag of the text.
  it('lets it go when the text position under the press is inside the selection', () => {
    const { selection, removeAllRanges } = selectionOver([], false, true);
    const target = {
      ownerDocument: { caretPositionFromPoint: () => ({ offsetNode: {}, offset: 3 }) },
    };

    expect(releaseSelectionUnder(press({ target } as never), selection)).toBe(true);
    expect(removeAllRanges).toHaveBeenCalledOnce();
  });

  it('keeps it for a press beside it, a Shift+click, a right-click and a double-click', () => {
    const { selection, removeAllRanges } = selectionOver([rect]);

    expect(releaseSelectionUnder(press({ clientY: 400 }), selection)).toBe(false);
    expect(releaseSelectionUnder(press({ shiftKey: true }), selection)).toBe(false);
    expect(releaseSelectionUnder(press({ button: 2 }), selection)).toBe(false);
    expect(releaseSelectionUnder(press({ detail: 2 }), selection)).toBe(false);
    expect(removeAllRanges).not.toHaveBeenCalled();
  });

  it('does nothing when nothing is selected', () => {
    expect(releaseSelectionUnder(press({}), selectionOver([rect], true).selection)).toBe(false);
    expect(releaseSelectionUnder(press({}), null)).toBe(false);
  });
});
