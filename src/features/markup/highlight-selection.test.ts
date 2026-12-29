import { describe, expect, it } from 'vitest';
import type { SelectionPayload } from '../select-copy/engine';
import { highlightFinishedSelection } from './highlight-selection';
import type { HighlightModeDeps, SelectionLike } from './highlight-selection';

const PAYLOAD: SelectionPayload = {
  docId: 'doc-1',
  readOn: null,
  text: 'the witness was not present',
  cite: null,
  citeConfidence: 'low',
  count: { pages: 1, firstPage: 5, lastPage: 5, lines: 1, pagesWithoutText: [] },
  marksWithheld: false,
  unmarkedPages: [],
  uncheckedPages: [],
  pages: [
    { page: 2, text: 'the witness was not present', quads: [{ x: 1, y: 2, width: 3, height: 4 }] },
  ],
};

class FakeSelection implements SelectionLike {
  cleared = false;
  constructor(
    private readonly text: string,
    readonly isCollapsed = text === ''
  ) {}
  toString(): string {
    return this.cleared ? '' : this.text;
  }
  removeAllRanges(): void {
    this.cleared = true;
  }
}

interface Setup {
  payload?: SelectionPayload | null;
  held?: unknown;
  refusal?: string | null;
}

function deps(selection: SelectionLike | null, setup: Setup = {}) {
  const payload = setup.payload === undefined ? PAYLOAD : setup.payload;
  const highlighted: SelectionPayload[] = [];
  const order: string[] = [];
  const read: unknown[] = [];
  const refused: string[] = [];
  const built: HighlightModeDeps = {
    read: () => selection,
    held: () => setup.held ?? null,
    refusal: () => setup.refusal ?? null,
    refuse: (reason) => refused.push(reason),
    payloadOf: (source) => {
      order.push('payload');
      read.push(source);
      return Promise.resolve(payload);
    },
    highlight: (value) => {
      order.push(
        selection instanceof FakeSelection && selection.cleared
          ? 'highlight-after-clear'
          : 'highlight'
      );
      highlighted.push(value);
      return Promise.resolve();
    },
  };
  return { built, highlighted, order, read, refused };
}

describe('highlightFinishedSelection', () => {
  it('highlights the selection through the payload, clearing it first', async () => {
    const selection = new FakeSelection('the witness was not present');
    const { built, highlighted, order } = deps(selection);

    expect(await highlightFinishedSelection(built)).toBe(true);
    expect(highlighted).toEqual([PAYLOAD]);
    expect(order).toEqual(['payload', 'highlight-after-clear']);
    expect(selection.cleared).toBe(true);
  });

  it('does nothing for a click (collapsed selection) or whitespace', async () => {
    for (const selection of [new FakeSelection(''), new FakeSelection('   ', false)]) {
      const { built, highlighted } = deps(selection);
      expect(await highlightFinishedSelection(built)).toBe(false);
      expect(highlighted).toEqual([]);
    }
  });

  it('does nothing when the selection is not on a page', async () => {
    const { built, highlighted, order } = deps(null);
    expect(await highlightFinishedSelection(built)).toBe(false);
    expect(highlighted).toEqual([]);
    expect(order).toEqual([]);
  });

  it('leaves the selection alone when the page has no text to mark there', async () => {
    const selection = new FakeSelection('scanned image');
    for (const payload of [null, { ...PAYLOAD, pages: [] }]) {
      const { built, highlighted } = deps(selection, { payload });
      expect(await highlightFinishedSelection(built)).toBe(false);
      expect(highlighted).toEqual([]);
    }
    expect(selection.cleared).toBe(false);
  });

  // Round 2 of the 2026-12-27 fix lane: a highlight-mode drag that ran past the
  // pages on screen marked only the pages still in the DOM, without a word.
  it('reads the selection the viewer holds, not the part of it still on screen', async () => {
    const held = {
      start: { page: 1, itemIndex: 27, offset: 0 },
      end: { page: 8, itemIndex: 1, offset: 16 },
    };
    const selection = new FakeSelection('pages five to eight, which is all the DOM still has');
    const { built, read, highlighted } = deps(selection, { held });

    expect(await highlightFinishedSelection(built)).toBe(true);
    expect(read).toEqual([held]);
    expect(highlighted).toEqual([PAYLOAD]);
  });

  it('falls back to the browser’s selection when the viewer holds none', async () => {
    const selection = new FakeSelection('the witness was not present');
    const { built, read } = deps(selection);

    await highlightFinishedSelection(built);
    expect(read).toEqual([selection]);
  });

  it('highlights nothing, says why, and keeps the selection when it cannot mark all of it', async () => {
    const reason = 'This selection runs over 40 pages.';
    const selection = new FakeSelection('a long passage');
    const { built, highlighted, refused } = deps(selection, { refusal: reason });

    expect(await highlightFinishedSelection(built)).toBe(false);
    expect(highlighted).toEqual([]);
    expect(refused).toEqual([reason]);
    expect(selection.cleared).toBe(false);
  });

  // Round 3 (release build, real mouse): a highlight across about 50 pages did
  // nothing and said nothing. A drag that ends off the page, or a Shift+click
  // far from where the selection began, leaves the browser with no selection
  // on a page – the viewer still holds it, and the limit has to be said.
  it('acts on the held selection when the browser has none on a page', async () => {
    const held = {
      start: { page: 1, itemIndex: 2, offset: 0 },
      end: { page: 4, itemIndex: 9, offset: 3 },
    };
    const { built, read, highlighted } = deps(null, { held });

    expect(await highlightFinishedSelection(built)).toBe(true);
    expect(read).toEqual([held]);
    expect(highlighted).toEqual([PAYLOAD]);
  });

  it('says the page limit for a held selection the browser no longer shows', async () => {
    const held = {
      start: { page: 1, itemIndex: 2, offset: 0 },
      end: { page: 60, itemIndex: 9, offset: 3 },
    };
    const reason = 'This selection runs over 60 pages.';
    const { built, highlighted, refused } = deps(new FakeSelection(''), { held, refusal: reason });

    expect(await highlightFinishedSelection(built)).toBe(false);
    expect(highlighted).toEqual([]);
    expect(refused).toEqual([reason]);
  });

  it('says so when a held selection has no text to mark, and stays quiet for a plain click', async () => {
    const held = {
      start: { page: 3, itemIndex: 0, offset: 0 },
      end: { page: 3, itemIndex: 0, offset: 1 },
    };
    const withHeld = deps(null, { held, payload: null });
    const click = deps(new FakeSelection(''), { payload: null });

    expect(await highlightFinishedSelection(withHeld.built)).toBe(false);
    expect(withHeld.refused).toEqual(['Nothing was highlighted: the selection holds no text.']);
    expect(await highlightFinishedSelection(click.built)).toBe(false);
    expect(click.refused).toEqual([]);
  });
});
