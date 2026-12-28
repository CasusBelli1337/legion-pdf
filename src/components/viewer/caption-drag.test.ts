/**
 * Round 2 of the 2026-12-27 fix lane. In a caption typed row by row, a drag
 * down the parties block selected the title block too: its words lie between
 * the parties' lines in the file's order. The drag is now kept to the block it
 * started in until the pointer enters the other one.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import {
  HELD_OUT_CLASS,
  beginBlockDrag,
  blockSideOf,
  crossIntoBlock,
  dragSide,
  isHeldOut,
  resetBlockDrag,
} from './caption-drag';

function span(side: string | null, block = 1) {
  const classes = new Set<string>();
  const attributes: Record<string, string | null> = {
    'data-page': '1',
    'data-block': side === null ? null : String(block),
    'data-side': side,
  };
  return {
    classList: {
      add: (name: string) => classes.add(name),
      remove: (name: string) => classes.delete(name),
      contains: (name: string) => classes.has(name),
    },
    getAttribute: (name: string) => attributes[name] ?? null,
  } as unknown as Element;
}

const party = span('left');
const title = [span('right'), span('right')];
const mark = span('mark');
const prose = span(null);

const layer = {
  querySelectorAll: (selector: string) =>
    selector.includes('data-side="right"')
      ? title
      : selector.includes('data-side="left"')
        ? [party]
        : [],
} as unknown as HTMLElement;

function press(target: Element, over: Partial<MouseEvent> = {}): MouseEvent {
  return { button: 0, shiftKey: false, target, ...over } as unknown as MouseEvent;
}

// The suite runs in Node: `instanceof Element` needs something to test against.
beforeEach(() => {
  (globalThis as { Element?: unknown }).Element ??= Object;
  resetBlockDrag();
});

describe('a drag that starts in one block of a caption', () => {
  it('holds the other block out of the selection', () => {
    beginBlockDrag(layer, press(party));

    expect(title.every(isHeldOut)).toBe(true);
    expect(isHeldOut(party)).toBe(false);
    expect(dragSide()).toEqual({ page: 1, block: 1, side: 'left' });
  });

  it('lets the other block in once the pointer enters it', () => {
    beginBlockDrag(layer, press(party));
    crossIntoBlock(title[1]);

    expect(title.some(isHeldOut)).toBe(false);
    expect(dragSide()).toBeNull();
  });

  it('keeps the hold after the button comes up, until the next press', () => {
    beginBlockDrag(layer, press(party));
    crossIntoBlock(prose);
    expect(title.every(isHeldOut)).toBe(true);

    beginBlockDrag(layer, press(prose));
    expect(title.some(isHeldOut)).toBe(false);
    expect(dragSide()).toBeNull();
  });

  it('holds nothing out for a drag from ordinary text, a mark, a Shift+click or a right-click', () => {
    for (const event of [
      press(prose),
      press(mark),
      press(party, { shiftKey: true }),
      press(party, { button: 2 }),
    ]) {
      beginBlockDrag(layer, event);
      expect(title.some(isHeldOut)).toBe(false);
      expect(dragSide()).toBeNull();
    }
  });

  it('knows which runs are a block side', () => {
    expect(blockSideOf(title[0] ?? null)).toEqual({ page: 1, block: 1, side: 'right' });
    expect(blockSideOf(mark)).toBeNull();
    expect(blockSideOf(prose)).toBeNull();
    expect(HELD_OUT_CLASS).toBe('heldOut');
  });
});
