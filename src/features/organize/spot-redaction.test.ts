import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@renderer/app/store';
import { useRedactionStore } from '@renderer/features/redact/redaction-store';
import { applyPageMove } from '@renderer/features/page-moves/subscribe';
import { pagesNow } from '@renderer/features/page-moves/pages-now';
import { markForRedaction } from './spot-redaction';

const SPOT = { page: 42, box: { x: 300, y: 597, width: 12, height: 14 } };

beforeEach(() => {
  useRedactionStore.setState({ docId: null, marks: [], shelf: {}, selectedId: null });
  useAppStore.getState().setNotice(null);
});

describe('Redact this spot', () => {
  it('hands the box to the redaction tool as a pending mark, and redacts nothing', () => {
    markForRedaction('doc-1', SPOT, pagesNow('doc-1'));
    const { docId, marks, run } = useRedactionStore.getState();
    expect(docId).toBe('doc-1');
    expect(marks.map(({ page, rect }) => ({ page, rect }))).toEqual([{ page: 42, rect: SPOT.box }]);
    expect(run.phase).toBe('idle');
    expect(useAppStore.getState().notice).toBe(
      'Marked that spot on page 42 for redaction. Nothing is removed until you open Redact and apply it.'
    );
  });

  it('keeps the marks already made on the same document', () => {
    markForRedaction('doc-1', SPOT, pagesNow('doc-1'));
    markForRedaction('doc-1', { ...SPOT, page: 33 }, pagesNow('doc-1'));
    expect(useRedactionStore.getState().marks.map((mark) => mark.page)).toEqual([42, 33]);
  });

  it('marks nothing when the pages moved while the question was up', () => {
    const askedOn = pagesNow('doc-1');
    applyPageMove('doc-1', { map: [2, 1] });
    markForRedaction('doc-1', SPOT, askedOn);
    expect(useRedactionStore.getState().marks).toEqual([]);
    expect(useAppStore.getState().notice).toContain('was not marked');
  });
});
