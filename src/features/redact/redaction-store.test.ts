import { beforeEach, describe, expect, it } from 'vitest';
import type { RedactionBox, TextMatch } from '@shared/types';
import { pagesNow } from '@renderer/features/page-moves/pages-now';
import { applyPageMove } from '@renderer/features/page-moves/subscribe';
import { useAppStore } from '@renderer/app/store';
import {
  hasPendingMarks,
  pendingMarkCount,
  SEARCHABLE_BY_DEFAULT,
  pagesOf,
  useRedactionStore,
  verifyStringsOf,
} from './redaction-store';

const RECT = { x: 10, y: 10, width: 40, height: 12 };

function state() {
  return useRedactionStore.getState();
}

/** Read from today's version of the document in front. */
const here = () => pagesNow(state().docId ?? '');

beforeEach(() => {
  useRedactionStore.setState({
    docId: 'doc-1',
    marks: [],
    selectedId: null,
    drawing: false,
    shelf: {},
    reOcr: SEARCHABLE_BY_DEFAULT,
    run: {
      phase: 'idle',
      sourceDocId: null,
      resultDocId: null,
      progress: null,
      receipt: null,
      error: null,
    },
  });
});

describe('marking', () => {
  it('adds a mark and selects it', () => {
    state().addMark(2, RECT, here());
    expect(state().marks).toHaveLength(1);
    expect(state().selectedId).toBe(state().marks[0]?.id);
  });

  it('moves a mark without disturbing the others', () => {
    state().addMark(1, RECT, here());
    state().addMark(2, RECT, here());
    const id = state().marks[0]?.id ?? '';
    state().updateMark(id, { ...RECT, x: 99 }, here());
    expect(state().marks[0]?.rect.x).toBe(99);
    expect(state().marks[1]?.rect.x).toBe(10);
  });

  it('removes a mark and clears the selection when it was the selected one', () => {
    state().addMark(1, RECT, here());
    const id = state().marks[0]?.id ?? '';
    state().removeMark(id);
    expect(state().marks).toEqual([]);
    expect(state().selectedId).toBeNull();
  });

  it('clears every mark at once', () => {
    state().addMark(1, RECT, here());
    state().addMark(2, RECT, here());
    state().clearMarks();
    expect(state().marks).toEqual([]);
  });
});

describe('marking every search hit', () => {
  const matches: TextMatch[] = [
    { page: 1, text: 'SSN 545-45-6789', index: 0, quads: [RECT] },
    { page: 4, text: 'SSN 545-45-6789', index: 1, quads: [RECT, { ...RECT, y: 40 }] },
  ];

  it('adds one mark per quad', () => {
    state().markMatches(matches, pagesNow('doc-1'));
    expect(state().marks).toHaveLength(3);
  });

  it('does not double-mark the same region when the search is run twice', () => {
    state().markMatches(matches, pagesNow('doc-1'));
    state().markMatches(matches, pagesNow('doc-1'));
    expect(state().marks).toHaveLength(3);
  });

  // Search, move two pages, Mark all: the bars went onto the wrong page and the
  // report said verified (review of 0.10.2, 2026-12-28; also in 0.10.1).
  it('marks nothing with hits found before the pages moved', () => {
    const foundOn = pagesNow('doc-1');
    applyPageMove('doc-1', { map: [2, 1, 3, 4] });
    expect(state().markMatches(matches, foundOn)).toBe(false);
    expect(state().marks).toEqual([]);
  });

  it('marks nothing with hits found on an earlier version, pages moved or not', () => {
    const open = (revision: number) =>
      useAppStore.setState({
        sessions: [
          {
            id: 'doc-1',
            filePath: null,
            fileName: 'Violet.pdf',
            bytes: new Uint8Array([1]),
            pageCount: 4,
            dirty: true,
            revision,
          },
        ],
      });
    open(1);
    const foundOn = pagesNow('doc-1');
    open(2);
    expect(state().markMatches(matches, foundOn)).toBe(false);
    expect(state().addMark(1, RECT, foundOn)).toBe(false);
    expect(state().markMatches(matches, pagesNow('doc-1'))).toBe(true);
    // The mark carries the version and page it was made on, and keeps them when it moves.
    applyPageMove('doc-1', { map: [2, 1, 3, 4] });
    expect(state().marks[0]).toMatchObject({ page: 2, made: { revision: 2, page: 1 } });
    applyPageMove('doc-1', { changed: [2] });
    expect(state().marks.map(({ page }) => page)).toEqual([4, 4]);
    useAppStore.setState({ sessions: [] });
  });

  it('keeps hand-drawn marks alongside the search hits', () => {
    state().addMark(9, RECT, here());
    state().markMatches(matches, pagesNow('doc-1'));
    expect(state().marks).toHaveLength(4);
  });
});

describe('switching documents', () => {
  // Live QA 2026-12-27: with the Redact panel open, switching tabs cleared the
  // marks, and the file could then be saved unredacted with no question asked.
  it('never shows one document its marks on another, and never loses them', () => {
    state().addMark(1, RECT, here());
    state().forDocument('doc-2');
    expect(state().marks).toEqual([]);
    expect(state().docId).toBe('doc-2');
    // Still pending on the document that was left: the save and close gates ask.
    expect(pendingMarkCount('doc-1')).toBe(1);
    expect(hasPendingMarks('doc-1')).toBe(true);

    state().addMark(4, RECT, here());
    state().forDocument('doc-1');
    expect(state().marks.map((mark) => mark.page)).toEqual([1]);
    expect(pendingMarkCount('doc-2')).toBe(1);
  });

  it('forgets the marks of a document that has closed', () => {
    state().addMark(1, RECT, here());
    state().forDocument('doc-2');
    state().retainDocuments(['doc-2']);
    expect(pendingMarkCount('doc-1')).toBe(0);
  });

  it('keeps the marks when the same document is re-announced', () => {
    state().addMark(1, RECT, here());
    state().forDocument('doc-1');
    expect(state().marks).toHaveLength(1);
  });

  it('leaves the searchable-output choice alone through everything but the tick box', () => {
    for (const chosen of [true, false]) {
      state().setReOcr(chosen);
      state().addMark(1, RECT, here());
      state().followPages('doc-1', { unknown: true });
      state().clearMarks();
      state().startRun('doc-1');
      state().failRun('It stopped.');
      state().resetRun();
      state().forDocument('doc-2');
      state().retainDocuments(['doc-2']);
      state().forDocument('doc-1');
      expect(state().reOcr).toBe(chosen);
    }
  });

  it('remembers the searchable-output preference across documents', () => {
    state().setReOcr(false);
    state().forDocument('doc-2');
    expect(state().reOcr).toBe(false);
  });
});

describe('the run and its receipt', () => {
  const RECEIPT = {
    verified: true,
    pagesRebuilt: [1, 4],
    instancesDestroyed: 2,
    survivingStrings: [],
    terms: [{ text: 'SSN 1', before: 2, remaining: 0, marked: 2 }],
  };

  it('keeps the receipt when the redacted document takes the foreground', () => {
    // Regression: applying opens the redacted document in a NEW tab and makes
    // it active. A receipt held per-active-document vanished at that moment,
    // so the attorney never saw the proof they had just been given.
    state().startRun('doc-1');
    state().noteResultDocument('doc-2');
    state().finishRun(RECEIPT);
    state().forDocument('doc-2');
    expect(state().run.phase).toBe('done');
    expect(state().run.receipt).toEqual(RECEIPT);
  });

  it('keeps it when the attorney switches back to the original', () => {
    state().startRun('doc-1');
    state().noteResultDocument('doc-2');
    state().finishRun(RECEIPT);
    state().forDocument('doc-2');
    state().forDocument('doc-1');
    expect(state().run.receipt).toEqual(RECEIPT);
  });

  it('drops it on a document that had nothing to do with the run', () => {
    state().startRun('doc-1');
    state().noteResultDocument('doc-2');
    state().finishRun(RECEIPT);
    state().forDocument('doc-9');
    expect(state().run.phase).toBe('idle');
    expect(state().run.receipt).toBeNull();
  });

  it('clears the marks once they have been destroyed', () => {
    state().addMark(1, RECT, here());
    state().startRun('doc-1');
    state().finishRun(RECEIPT);
    expect(state().marks).toEqual([]);
  });

  it('keeps the marks after a failure, so the attorney can try again', () => {
    state().addMark(1, RECT, here());
    state().startRun('doc-1');
    state().failRun('The redaction was NOT applied.');
    expect(state().marks).toHaveLength(1);
    expect(state().run.phase).toBe('failed');
    expect(state().run.error).toContain('NOT applied');
  });

  it('only records progress for the document being redacted', () => {
    state().startRun('doc-1');
    state().noteProgress({ docId: 'doc-1', phase: 'Photographing page', current: 1, total: 2 });
    expect(state().run.progress?.current).toBe(1);
    state().resetRun();
    state().noteProgress({ docId: 'doc-1', phase: 'Photographing page', current: 2, total: 2 });
    expect(state().run.progress).toBeNull();
  });
});

describe('what the run is told', () => {
  const marks: RedactionBox[] = [
    { id: 'a', page: 4, rect: RECT },
    { id: 'b', page: 1, rect: RECT, sourceMatch: { page: 1, text: 'SSN 1', index: 0, quads: [] } },
    { id: 'c', page: 4, rect: RECT, sourceMatch: { page: 4, text: 'ssn 1', index: 1, quads: [] } },
  ];

  it('lists the affected pages once each, in order', () => {
    expect(pagesOf(marks)).toEqual([1, 4]);
  });

  it('collects the text of every search hit, de-duplicated', () => {
    expect(verifyStringsOf(marks)).toEqual(['SSN 1']);
  });

  it('contributes nothing from hand-drawn boxes — those are proved page by page', () => {
    expect(verifyStringsOf([{ id: 'a', page: 1, rect: RECT }])).toEqual([]);
  });
});

/**
 * F-7. With the box unticked a redacted production comes back as a pure raster:
 * every page extracts to an empty string and the attorney only finds out when
 * someone downstream cannot search the set. The destruction is identical on
 * both paths, so searchable is the default and the panel says so both ways.
 */
describe('the searchable-output default', () => {
  it('starts ticked, so a redacted production is searchable unless it is turned off', () => {
    expect(SEARCHABLE_BY_DEFAULT).toBe(true);
    expect(useRedactionStore.getInitialState().reOcr).toBe(true);
  });
});

/**
 * What the save gate and the close guard ask the store, from outside React.
 * Marks are the one kind of unsaved work `session.dirty` cannot see — the file's
 * bytes have not changed — so both guards read the count from here.
 */
describe('pending marks, seen from outside React', () => {
  it('counts the marks waiting on this document', () => {
    expect(hasPendingMarks('doc-1')).toBe(false);
    state().addMark(2, RECT, here());
    state().addMark(5, RECT, here());
    expect(pendingMarkCount('doc-1')).toBe(2);
    expect(hasPendingMarks('doc-1')).toBe(true);
  });

  // Marking is scoped to one document; another file's save must never be
  // stopped by marks that do not belong to it.
  it('counts nothing for any other document', () => {
    state().addMark(2, RECT, here());
    expect(pendingMarkCount('doc-2')).toBe(0);
    expect(hasPendingMarks('doc-2')).toBe(false);
  });

  it('drops to nothing once the marks have been applied', () => {
    state().addMark(2, RECT, here());
    state().finishRun({
      verified: true,
      pagesRebuilt: [2],
      instancesDestroyed: 1,
      survivingStrings: [],
      terms: [],
    });
    expect(hasPendingMarks('doc-1')).toBe(false);
  });
});

// Live QA 2026-12-27: a box on page 2 stayed "page 2" after page 1 was deleted,
// so Apply destroyed the wrong page and left the secret readable.
describe('marks follow their pages', () => {
  it('moves a hand-drawn box with its page when an earlier page is deleted', () => {
    state().addMark(2, RECT, here());
    expect(state().followPages('doc-1', { map: [null, 1, 2] })).toBeNull();
    expect(state().marks.map((mark) => mark.page)).toEqual([1]);
  });

  it('drops a mark with the page it was on, deselects it, and says why', () => {
    state().addMark(1, RECT, here());
    expect(state().selectedId).not.toBeNull();
    const note = state().followPages('doc-1', { map: [null, 1] });
    expect(state().marks).toEqual([]);
    expect(state().selectedId).toBeNull();
    expect(note).toContain('went with it');
  });

  it('drops every mark when the pages changed in a way nobody declared', () => {
    state().addMark(1, RECT, here());
    state().addMark(3, RECT, here());
    const note = state().followPages('doc-1', { unknown: true });
    expect(pendingMarkCount('doc-1')).toBe(0);
    expect(note).toContain('Nothing has been redacted');
  });

  it('follows on a document that is not in front', () => {
    state().addMark(2, RECT, here());
    state().forDocument('doc-2');
    expect(state().followPages('doc-1', { map: [null, 1, 2] })).toBeNull();
    state().forDocument('doc-1');
    expect(state().marks.map((mark) => mark.page)).toEqual([1]);
  });

  it('ignores a move in a document with no marks', () => {
    state().addMark(2, RECT, here());
    expect(state().followPages('doc-2', { unknown: true })).toBeNull();
    expect(state().marks.map((mark) => mark.page)).toEqual([2]);
  });
});

// Regression QA 2026-12-27: switching tabs during a redaction left the
// original still showing its marks as pending after the copy was made.
describe('finishing a run after the attorney went to another tab', () => {
  it('clears the marks that were applied, and leaves the other document alone', () => {
    state().addMark(1, RECT, here());
    state().startRun('doc-1');
    state().forDocument('doc-2');
    state().addMark(3, RECT, here());

    state().finishRun({ passed: true } as never, 'doc-1');

    expect(pendingMarkCount('doc-1')).toBe(0);
    expect(pendingMarkCount('doc-2')).toBe(1);
    expect(state().marks.map((mark) => mark.page)).toEqual([3]);
  });
});
