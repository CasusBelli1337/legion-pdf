import { beforeEach, describe, expect, it } from 'vitest';
import {
  forgetPage,
  FOUND_BEFORE_CHANGE,
  notePageShown,
  pagesNow,
} from '@renderer/features/page-moves/pages-now';
import type { PDFDocumentProxy } from '@renderer/lib/pdfjs';
import type { HighlightOptions, TextMatch } from '@shared/types';
import { useRedactionStore } from '../redact/redaction-store';
import type { CommentDraft } from '../comments/comments-store';
import {
  commentHint,
  commentOnSelection,
  copySelection,
  copySelectionWithCite,
  highlightReceipt,
  highlightSelection,
  liveActionDeps,
  MarksRefusedError,
  redactSelection,
  textWithCite,
} from './menu-actions';
import type { SelectionActionDeps } from './menu-actions';
import type { SelectionPayload } from './engine';

interface RanOp {
  docId: string;
  label: string;
  receipt: string | null;
}

interface Recorded {
  deps: SelectionActionDeps;
  clipboard: string[];
  highlights: Array<{ docId: string; options: HighlightOptions }>;
  redactions: Array<{ docId: string; matches: readonly TextMatch[] }>;
  comments: CommentDraft[];
  ops: RanOp[];
}

function recorder(overrides: Partial<SelectionActionDeps> = {}): Recorded {
  const clipboard: string[] = [];
  const highlights: Recorded['highlights'] = [];
  const redactions: Recorded['redactions'] = [];
  const comments: CommentDraft[] = [];
  const ops: RanOp[] = [];
  return {
    clipboard,
    highlights,
    redactions,
    comments,
    ops,
    deps: {
      writeText: (text) => {
        clipboard.push(text);
        return Promise.resolve();
      },
      highlight: (docId, options) => {
        highlights.push({ docId, options });
        return Promise.resolve(undefined);
      },
      markRedactions: (docId, matches) => {
        redactions.push({ docId, matches });
        return true;
      },
      startComment: (draft) => {
        comments.push(draft);
      },
      report: () => undefined,
      // Stands in for the real completion path: it runs the work and keeps the
      // receipt the footer would have shown.
      runOp: async (docId, label, work) => {
        const entry: RanOp = { docId, label, receipt: null };
        ops.push(entry);
        entry.receipt = await work();
      },
      ...overrides,
    },
  };
}

const PAYLOAD: SelectionPayload = {
  docId: 'doc-1',
  readOn: pagesNow('doc-1'),
  text: 'A. I did not read the whole document.',
  cite: {
    basis: 'printed',
    startPage: 3,
    startLine: 10,
    endPage: 3,
    endLine: 15,
    formatted: '(3:10-15)',
  },
  citeConfidence: 'high',
  count: { pages: 1, firstPage: 5, lastPage: 5, lines: 1, pagesWithoutText: [] },
  marksWithheld: false,
  unmarkedPages: [],
  uncheckedPages: [],
  pages: [
    {
      page: 5,
      text: 'A. I did not read the whole document.',
      quads: [
        { x: 90, y: 700, width: 200, height: 11 },
        { x: 90, y: 676, width: 180, height: 11 },
      ],
    },
    {
      page: 6,
      text: 'It continued onto the next page.',
      quads: [{ x: 90, y: 720, width: 160, height: 11 }],
    },
  ],
};

describe('copy', () => {
  it('copies the flowing text with no cite appended', async () => {
    const recorded = recorder();
    await copySelection(PAYLOAD, recorded.deps);

    expect(recorded.clipboard).toEqual(['A. I did not read the whole document.']);
  });

  it('appends the cite after a single space', async () => {
    const recorded = recorder();
    await copySelectionWithCite(PAYLOAD, recorded.deps);

    expect(recorded.clipboard).toEqual(['A. I did not read the whole document. (3:10-15)']);
  });

  it('copies the text unchanged when there is no cite to append', () => {
    expect(textWithCite({ ...PAYLOAD, cite: null })).toBe('A. I did not read the whole document.');
  });
});

describe('highlight', () => {
  it('calls the stamp channel once per page, with that page rectangles', async () => {
    const recorded = recorder();
    const pages = await highlightSelection(PAYLOAD, recorded.deps);

    expect(pages).toBe(2);
    expect(recorded.highlights.map((call) => call.options.page)).toEqual([5, 6]);
    expect(recorded.highlights[0]?.docId).toBe('doc-1');
    expect(recorded.highlights[0]?.options.rects).toHaveLength(2);
  });

  /**
   * F-2. The menu used to call `stamp.highlight` and walk away: the bytes
   * changed, the screen did not, the tab never went dirty, and closing it threw
   * the highlight away with no prompt. Every channel call must now sit INSIDE
   * the completion path, which is what re-reads the document and sets the dirty
   * flag and the undo state along with it.
   */
  it('never touches the stamp channel outside the completion path', async () => {
    // A completion path that declines to run the work must produce no writes.
    const recorded = recorder({ runOp: () => Promise.resolve(undefined) });
    await highlightSelection(PAYLOAD, recorded.deps);

    expect(recorded.highlights).toEqual([]);
  });

  it('settles the whole selection in ONE completion, not one per page', async () => {
    const recorded = recorder();
    await highlightSelection(PAYLOAD, recorded.deps);

    expect(recorded.ops).toHaveLength(1);
    expect(recorded.ops[0]?.docId).toBe('doc-1');
    expect(recorded.ops[0]?.label).toBe('Highlighting the selection');
  });

  it('reports what landed, and that it is not saved yet', async () => {
    const recorded = recorder();
    await highlightSelection(PAYLOAD, recorded.deps);

    expect(recorded.ops[0]?.receipt).toBe(
      'Highlighted 3 areas on 2 pages. Save the document to keep it.'
    );
  });

  it('names the page and the singular when only one area was marked', async () => {
    const recorded = recorder();
    const single = { ...PAYLOAD, pages: [PAYLOAD.pages[1] as SelectionPayload['pages'][number]] };
    await highlightSelection(single, recorded.deps);

    expect(recorded.ops[0]?.receipt).toBe(
      'Highlighted 1 area on page 6. Save the document to keep it.'
    );
  });

  it('counts areas, not pages, in the receipt', () => {
    expect(highlightReceipt(4, [3])).toBe(
      'Highlighted 4 areas on page 3. Save the document to keep it.'
    );
  });
});

describe('the live wiring', () => {
  // The defect was a missing dependency, so its absence is what gets pinned.
  it('gives highlight a real completion path to run in', () => {
    expect(typeof liveActionDeps().runOp).toBe('function');
  });
});

describe('redact', () => {
  it('hands one match per page to the redaction store', () => {
    const recorded = recorder();
    const quads = redactSelection(PAYLOAD, recorded.deps);

    expect(quads).toBe(3);
    expect(recorded.redactions).toHaveLength(1);
    expect(recorded.redactions[0]?.matches.map((match) => match.page)).toEqual([5, 6]);
  });

  /**
   * F-2's sibling question: Redact shares no part of the gap, because it writes
   * nothing. A mark is panel state until the attorney confirms the destruction,
   * so there is no document change for the completion path to settle and no
   * receipt to show.
   */
  it('changes no bytes and runs no completion of its own', () => {
    const recorded = recorder();
    redactSelection(PAYLOAD, recorded.deps);

    expect(recorded.ops).toEqual([]);
    expect(recorded.highlights).toEqual([]);
  });

  it('gives every selection-derived match its own ordinal', () => {
    const recorded = recorder();
    redactSelection(PAYLOAD, recorded.deps);
    redactSelection(PAYLOAD, recorded.deps);
    const ordinals = recorded.redactions.flatMap((call) =>
      call.matches.map((match) => match.index)
    );

    expect(new Set(ordinals).size).toBe(ordinals.length);
    for (const ordinal of ordinals) expect(ordinal).toBeGreaterThan(999_999);
  });
});

describe('the live redaction wiring', () => {
  it('marks nothing while any page of the selection shows its old words', () => {
    // Page 6 stands as it was before a change; the version the selection was read on is today's.
    notePageShown(PAYLOAD.docId, 6, {} as PDFDocumentProxy);
    const live = { ...PAYLOAD, readOn: pagesNow(PAYLOAD.docId) };
    expect(() => redactSelection(live, liveActionDeps())).toThrow(FOUND_BEFORE_CHANGE);
    expect(useRedactionStore.getState().marks).toEqual([]);
    forgetPage(PAYLOAD.docId, 6);
    redactSelection(live, liveActionDeps());
    expect(new Set(useRedactionStore.getState().marks.map(({ page }) => page))).toEqual(
      new Set([5, 6])
    );
  });

  beforeEach(() => {
    useRedactionStore.setState({ docId: null, marks: [], shelf: {}, selectedId: null });
  });

  it('produces marks the redaction panel can already apply', () => {
    const deps: SelectionActionDeps = recorder({
      markRedactions: (docId, matches, readOn) => {
        const store = useRedactionStore.getState();
        store.forDocument(docId);
        return useRedactionStore.getState().markMatches(matches, readOn);
      },
    }).deps;
    redactSelection(PAYLOAD, deps);
    const { docId, marks } = useRedactionStore.getState();

    expect(docId).toBe('doc-1');
    expect(marks).toHaveLength(3);
    expect(new Set(marks.map((mark) => mark.id)).size).toBe(3);
    expect(marks.every((mark) => mark.sourceMatch !== undefined)).toBe(true);
  });

  it('says so, and marks nothing, when the pages changed after the selection was read', () => {
    const stale = { docId: 'doc-1', revision: 3, news: 0 };
    for (const readOn of [stale, null])
      expect(() => redactSelection({ ...PAYLOAD, readOn }, liveActionDeps())).toThrow(
        FOUND_BEFORE_CHANGE
      );
    expect(useRedactionStore.getState().marks).toEqual([]);
  });
});

describe('commentOnSelection', () => {
  const ONE_PAGE: SelectionPayload = { ...PAYLOAD, pages: PAYLOAD.pages.slice(0, 1) };

  it('opens a note tied to the selected words: their page, their lines, their text', () => {
    const recorded = recorder();

    expect(commentOnSelection(ONE_PAGE, recorded.deps)).toBe(true);
    expect(recorded.comments).toEqual([
      {
        docId: 'doc-1',
        page: 5,
        at: { x: 90, y: 711 },
        words: { quads: PAYLOAD.pages[0]?.quads, quote: PAYLOAD.text },
      },
    ]);
    // Nothing is written until the attorney saves the note in the editor.
    expect(recorded.ops).toEqual([]);
  });

  it('is offered one page at a time, and says so on a selection across a page break', () => {
    const recorded = recorder();

    expect(commentHint(ONE_PAGE)).toBeNull();
    expect(commentHint(PAYLOAD)).toBe('Select within one page to comment.');
    expect(commentOnSelection(PAYLOAD, recorded.deps)).toBe(false);
    expect(recorded.comments).toEqual([]);
  });
});

/**
 * Round 2 of the 2026-12-27 fix lane: a mark that could cover only part of the
 * selection is refused before anything is drawn, with the reason.
 */
describe('marks that would cover only part of the selection', () => {
  const LONG: SelectionPayload = {
    ...PAYLOAD,
    pages: [],
    marksWithheld: true,
    count: { pages: 40, firstPage: 1, lastPage: 40, lines: 1200, pagesWithoutText: [] },
  };
  const UNPLACED: SelectionPayload = { ...PAYLOAD, unmarkedPages: [6] };

  it.each([
    ['runs past the page limit', LONG, /runs over 40 pages/],
    ['has a page whose words cannot be placed', UNPLACED, /page 6 could not be placed/],
  ])('refuses to highlight a selection that %s', async (_, payload, reason) => {
    const recorded = recorder();

    await expect(highlightSelection(payload, recorded.deps)).rejects.toThrow(reason);
    expect(recorded.highlights).toEqual([]);
    expect(recorded.ops).toEqual([]);
  });

  it('refuses to redact it, and hands over no marks', () => {
    const recorded = recorder();

    expect(() => redactSelection(UNPLACED, recorded.deps)).toThrow(MarksRefusedError);
    expect(() => redactSelection(LONG, recorded.deps)).toThrow(MarksRefusedError);
    expect(recorded.redactions).toEqual([]);
  });
});
