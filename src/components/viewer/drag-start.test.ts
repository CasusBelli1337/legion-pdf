/**
 * Round 3, the Windows release build: a drag begun just left of a line copied
 * "efendant Halverson". On the first move of a drag Chromium starts the
 * selection again from the text under the pointer at that moment, which by
 * then was one letter into the line. The start is put where the press belongs
 * and put back every time the browser moves it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { beginDragStart, endDragStart, holdDragStart, noteDragMove } from './drag-start';

const PRECEDING = 2;
const FOLLOWING = 4;

/** Text nodes in page order; `compareDocumentPosition` answers from that order. */
function textNodes(texts: readonly string[]) {
  const nodes = texts.map((textContent, order) => ({
    nodeType: 3,
    textContent,
    order,
    isConnected: true,
    compareDocumentPosition(other: { order: number }): number {
      return other.order < this.order ? PRECEDING : FOLLOWING;
    },
  }));
  return nodes as unknown as Array<Node & { isConnected: boolean }>;
}

const [above, line, below] = textNodes([
  'Plaintiff Margaret Okonkwo-Reyes served her Special Interrogatories',
  'defendant Halverson Dynamics, Inc. on June 9, 2026.',
  'objections to every one of the twenty-two interrogatories',
]) as [Node, Node & { isConnected: boolean }, Node];

function spanOf(node: Node, box: [number, number, number, number]) {
  const [left, top, right, bottom] = box;
  return {
    firstChild: node,
    textContent: node.textContent,
    getAttribute: (name: string) => (name === 'data-item-index' ? '1' : null),
    getBoundingClientRect: () => ({ left, top, right, bottom }),
    ownerDocument: {},
  };
}

function selectionAt(
  anchorNode: Node | null,
  anchorOffset: number,
  focusNode = anchorNode,
  focusOffset = anchorOffset
) {
  const state = { anchorNode, anchorOffset, focusNode, focusOffset };
  return {
    get anchorNode() {
      return state.anchorNode;
    },
    get anchorOffset() {
      return state.anchorOffset;
    },
    get focusNode() {
      return state.focusNode;
    },
    get focusOffset() {
      return state.focusOffset;
    },
    get isCollapsed() {
      return state.anchorNode === state.focusNode && state.anchorOffset === state.focusOffset;
    },
    rangeCount: focusNode === null ? 0 : 1,
    collapse: vi.fn((node: Node, offset: number) => {
      Object.assign(state, {
        anchorNode: node,
        anchorOffset: offset,
        focusNode: node,
        focusOffset: offset,
      });
    }),
    setBaseAndExtent: vi.fn((node: Node, offset: number, focus: Node, to: number) => {
      Object.assign(state, {
        anchorNode: node,
        anchorOffset: offset,
        focusNode: focus,
        focusOffset: to,
      });
    }),
  };
}

type FakeSelection = ReturnType<typeof selectionAt>;
const asSelection = (selection: FakeSelection): Selection => selection as unknown as Selection;

const spans = [
  spanOf(above, [392.8, 264.3, 1022.4, 282.3]),
  spanOf(line, [338.8, 300.3, 1037.2, 318.3]),
  spanOf(below, [338.8, 336.3, 1035.1, 354.3]),
];

const layer = {
  querySelectorAll: () => spans,
  ownerDocument: { getSelection: () => null },
} as unknown as HTMLElement;

function press(x: number, y: number, over: Partial<MouseEvent> = {}): MouseEvent {
  return {
    button: 0,
    shiftKey: false,
    detail: 1,
    clientX: x,
    clientY: y,
    target: layer,
    ...over,
  } as MouseEvent;
}

beforeEach(() => {
  vi.useFakeTimers();
  endDragStart();
  line.isConnected = true;
});

describe('a drag that starts just left of a line', () => {
  it('starts at the line’s first letter', () => {
    const start = beginDragStart(layer, press(336.8, 309.3));

    expect(start).toMatchObject({ node: line, offset: 0 });
  });

  it('puts the start back when the browser moves it one letter in on the first move', () => {
    beginDragStart(layer, press(336.8, 309.3));
    const selection = selectionAt(line, 1, line, 9);

    holdDragStart(asSelection(selection));

    expect(selection.setBaseAndExtent).toHaveBeenCalledWith(line, 0, line, 9);
    expect([selection.anchorNode, selection.anchorOffset]).toEqual([line, 0]);
  });

  it('leaves a selection alone that already starts where it should', () => {
    beginDragStart(layer, press(336.8, 309.3));
    const selection = selectionAt(line, 0, below, 20);

    holdDragStart(asSelection(selection));

    expect(selection.setBaseAndExtent).not.toHaveBeenCalled();
  });

  it('places a caret at the start when the browser placed none', () => {
    beginDragStart(layer, press(302.4, 315.1));
    const selection = selectionAt(null, 0);

    holdDragStart(asSelection(selection));

    expect(selection.collapse).toHaveBeenCalledWith(line, 0);
  });

  it('starts from the END of the line when the drag goes up, so the line pressed beside is taken', () => {
    beginDragStart(layer, press(308, 309.3));
    const selection = selectionAt(line, 0, above, 12);

    holdDragStart(asSelection(selection));

    expect(selection.setBaseAndExtent).toHaveBeenCalledWith(
      line,
      line.textContent?.length,
      above,
      12
    );
  });

  it('lets go once the page it started on has left the DOM', () => {
    beginDragStart(layer, press(336.8, 309.3));
    line.isConnected = false;
    const selection = selectionAt(below, 4, below, 30);

    holdDragStart(asSelection(selection));

    expect(selection.setBaseAndExtent).not.toHaveBeenCalled();
  });
});

describe('the caret the browser places for a press on empty paper', () => {
  // In a caption it was the end of the case number: held to as the drag's other
  // end, it lit up the whole column wherever the button came up.
  it('is moved to the start of the line, not selected up to', () => {
    beginDragStart(layer, press(336.8, 309.3));
    const selection = selectionAt(below, 20);

    holdDragStart(asSelection(selection));

    expect(selection.setBaseAndExtent).not.toHaveBeenCalled();
    expect(selection.collapse).toHaveBeenCalledWith(line, 0);
  });

  it('still counts as placed after a move that goes nowhere, as Windows reports them', () => {
    beginDragStart(layer, press(336.8, 309.3));
    noteDragMove(press(336.8, 309.3));
    const selection = selectionAt(below, 20);

    holdDragStart(asSelection(selection));

    expect(selection.collapse).toHaveBeenCalledWith(line, 0);
  });

  it('is where the pointer is once the drag has moved', () => {
    beginDragStart(layer, press(336.8, 309.3));
    noteDragMove(press(420, 345));
    const selection = selectionAt(below, 9);

    holdDragStart(asSelection(selection));

    expect(selection.setBaseAndExtent).toHaveBeenCalledWith(line, 0, below, 9);
  });
});

describe('presses that are the browser’s own', () => {
  it.each([
    ['a press on a word', { target: spans[1] }],
    ['a Shift+click', { shiftKey: true }],
    ['a double-click', { detail: 2 }],
    ['a right-click', { button: 2 }],
  ])('does not move the start of %s', (_, over) => {
    expect(beginDragStart(layer, press(336.8, 309.3, over as Partial<MouseEvent>))).toBeNull();

    const selection = selectionAt(line, 5, line, 9);
    holdDragStart(asSelection(selection));
    expect(selection.setBaseAndExtent).not.toHaveBeenCalled();
  });

  it('holds nothing after the button comes up', () => {
    beginDragStart(layer, press(336.8, 309.3));
    endDragStart();
    const selection = selectionAt(line, 1, line, 9);

    holdDragStart(asSelection(selection));

    expect(selection.setBaseAndExtent).not.toHaveBeenCalled();
  });
});
