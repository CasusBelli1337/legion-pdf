/**
 * Lane 17 live QA: Select All then Copy, after a redaction, put the redacted
 * words on the clipboard – the redaction report in the tool panel quotes them,
 * and Select All takes in the whole window. A selection that spills out of the
 * page run is cut back to the document.
 */

import { describe, expect, it } from 'vitest';
import {
  keepSelectionInDocument,
  selectsWholeDocument,
  spillsOutOfDocument,
} from './document-selection';
import type { PageRun, RangeLike, SpillSelection } from './document-selection';

/** Nodes in window order: the toolbar, the report panel, the page run's text, the footer. */
const ORDER = ['toolbar', 'report-panel', 'page-start', 'page-text', 'page-end', 'footer'];
const PAGES: PageRun = { contains: (node: unknown) => String(node).startsWith('page-') };

function rangeOf(start: string, end: string): RangeLike {
  const at = (node: unknown): number => ORDER.indexOf(String(node));
  return {
    startContainer: start,
    startOffset: 0,
    endContainer: end,
    endOffset: 0,
    compareBoundaryPoints(how, other) {
      const [mine, theirs] = how === 0 ? [start, other.startContainer] : [end, other.endContainer];
      return Math.sign(at(mine) - at(theirs));
    },
  };
}

function selectionOf(anchor: string, focus: string) {
  const state = { anchor, focus, set: 0 };
  const selection: SpillSelection = {
    isCollapsed: false,
    rangeCount: 1,
    get anchorNode() {
      return state.anchor;
    },
    get focusNode() {
      return state.focus;
    },
    containsNode: () =>
      ORDER.indexOf(state.anchor) <= ORDER.indexOf('page-end') &&
      ORDER.indexOf(state.focus) >= ORDER.indexOf('page-start'),
    getRangeAt: () => rangeOf(state.anchor, state.focus),
    setBaseAndExtent(anchorNode: unknown, _a: number, focusNode: unknown) {
      state.anchor = String(anchorNode);
      state.focus = String(focusNode);
      state.set += 1;
    },
  };
  return { selection, state };
}

const WHOLE = rangeOf('page-start', 'page-end');

describe('a selection that spills out of the document', () => {
  it('Select All (toolbar to footer) is cut back to the page run, so the report panel is not copied', () => {
    const { selection, state } = selectionOf('toolbar', 'footer');
    expect(spillsOutOfDocument(selection, PAGES)).toBe(true);
    expect(keepSelectionInDocument(selection, PAGES, WHOLE)).toBe(true);
    expect([state.anchor, state.focus]).toEqual(['page-start', 'page-end']);
    expect(spillsOutOfDocument(selection, PAGES)).toBe(false);
  });

  it('a drag from the page into the footer keeps its start and ends with the page run', () => {
    const { selection, state } = selectionOf('page-text', 'footer');
    expect(keepSelectionInDocument(selection, PAGES, WHOLE)).toBe(true);
    expect([state.anchor, state.focus]).toEqual(['page-text', 'page-end']);
  });

  it('leaves a selection inside the document alone', () => {
    const { selection, state } = selectionOf('page-start', 'page-text');
    expect(keepSelectionInDocument(selection, PAGES, WHOLE)).toBe(false);
    expect(state.set).toBe(0);
  });

  it('leaves a selection wholly in a panel alone – that was selected on purpose', () => {
    const { selection, state } = selectionOf('toolbar', 'report-panel');
    expect(spillsOutOfDocument(selection, PAGES)).toBe(false);
    expect(keepSelectionInDocument(selection, PAGES, WHOLE)).toBe(false);
    expect(state.set).toBe(0);
  });

  it('does nothing with no selection, a caret, or no viewer', () => {
    const { selection } = selectionOf('toolbar', 'footer');
    expect(spillsOutOfDocument(null, PAGES)).toBe(false);
    expect(spillsOutOfDocument(selection, null)).toBe(false);
    expect(spillsOutOfDocument({ ...selection, isCollapsed: true }, PAGES)).toBe(false);
  });
});

// Live QA 2026-12-27, D2a: Select All has to be told apart from a drag that
// strays into a panel, because only Select All means every page of the file.
describe('telling Select All from a drag that strays', () => {
  const WHOLE = rangeOf('page-start', 'page-end');

  it('knows a selection of the whole window as the whole document', () => {
    expect(selectsWholeDocument(selectionOf('toolbar', 'footer').selection, PAGES, WHOLE)).toBe(
      true
    );
  });

  it('does not take a drag from the pages into a panel for the whole document', () => {
    expect(selectsWholeDocument(selectionOf('page-text', 'footer').selection, PAGES, WHOLE)).toBe(
      false
    );
    expect(selectsWholeDocument(selectionOf('page-text', 'page-end').selection, PAGES, WHOLE)).toBe(
      false
    );
  });
});
