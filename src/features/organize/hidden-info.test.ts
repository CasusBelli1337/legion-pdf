/**
 * Remove hidden information as the attorney meets it: looked for first, listed
 * as a checklist in the strip above the page, then ONE scrub call (so one Undo
 * takes it back).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DocumentSession,
  HiddenInfoSummary,
  OpResult,
  ProgressEvent,
  ScrubDetail,
} from '@shared/types';
import { useAppStore } from '@renderer/app/store';
import { isStillNow } from '@renderer/features/page-moves/pages-now';
import { applyPageMove } from '@renderer/features/page-moves/subscribe';
import { answerPrompt, toggleLine, useDocumentPromptStore } from './document-prompt';
import { removeHiddenInformationFrom } from './hidden-info';

const PROOF = 'The changed page was drawn before and after: the pictures are identical.';

const DETAIL: ScrubDetail = {
  clearedFields: ['Document properties (Author)'],
  attachmentsFound: 1,
  attachmentsRemoved: 1,
  commentsFound: 4,
  commentsRemoved: 4,
  revisionsBefore: 1,
  unreferencedRemoved: 0,
  reported: ['The text and pictures on the pages were not changed.'],
  couldNotCheck: [],
  proof: PROOF,
};

const SUMMARY: HiddenInfoSummary = {
  comments: 4,
  attachments: 1,
  findings: [
    { category: 'comments', count: 4, pages: [2], defaultOn: true },
    { category: 'attachments', count: 1, pages: [], defaultOn: true },
    { category: 'bookmarks', count: 3, pages: [], defaultOn: false },
  ],
  passages: [],
  couldNotCheck: [{ pages: [5], reason: 'the page is one picture with no text' }],
};

const NOTHING_FOUND: HiddenInfoSummary = {
  comments: 0,
  attachments: 0,
  findings: [],
  passages: [],
  couldNotCheck: [],
};

const ops = {
  inspectHidden: vi.fn(async (): Promise<HiddenInfoSummary> => SUMMARY),
  scrubMetadata: vi.fn(async (): Promise<OpResult<ScrubDetail>> => ({
    bytes: new Uint8Array([1]),
    pagesIn: 1,
    pagesOut: 1,
    detail: DETAIL,
  })),
};
const progress: { emit: ((event: ProgressEvent) => void) | null } = { emit: null };
const cancelHidden = vi.fn(async (): Promise<void> => undefined);
vi.stubGlobal('window', {
  librarius: {
    ops: { ...ops, cancelHidden },
    onProgress: (_channel: string, callback: (event: ProgressEvent) => void) => {
      progress.emit = callback;
      return () => {
        progress.emit = null;
      };
    },
  },
});

/** The checklist, not the "looking" strip that is up while main reads the document. */
async function checklistIsUp(): Promise<void> {
  await vi.waitFor(() => expect(useDocumentPromptStore.getState().prompt?.checklist).toBeDefined());
}

/** Runs the flow, untouched ticks unless `toggle` says otherwise, then presses `answer`. */
async function runAnswering(answer: string, toggle: string[] = []): Promise<string[]> {
  const receipts: string[] = [];
  const flow = removeHiddenInformationFrom('doc-1', async (work) => {
    receipts.push(await work());
  });
  await checklistIsUp();
  toggle.forEach(toggleLine);
  answerPrompt(answer);
  await flow;
  return receipts;
}

beforeEach(() => {
  vi.clearAllMocks();
  useDocumentPromptStore.setState({ prompt: null, ticked: [], answer: null, shown: null });
  ops.inspectHidden.mockImplementation(async () => SUMMARY);
});

describe('Remove hidden information', () => {
  it('lists what it found as a checklist in the strip, defaults ticked', async () => {
    const flow = removeHiddenInformationFrom('doc-1', async () => undefined);
    await checklistIsUp();
    const { prompt, ticked } = useDocumentPromptStore.getState();
    expect(prompt?.message).toBe('Remove hidden information');
    expect(prompt?.details).toEqual([
      'Properties and metadata, unused fonts and search indexes are always removed.',
    ]);
    expect(prompt?.checklist?.map((line) => line.label)).toEqual([
      'Comments and markup',
      'Attached files',
      'Bookmarks',
    ]);
    expect(prompt?.footnotes).toEqual([
      'Could not check: the page is one picture with no text (page 5)',
    ]);
    expect(prompt?.choices.map((choice) => choice.label)).toEqual(['Remove', 'Cancel']);
    expect(ticked).toEqual(['comments', 'attachments']);
    answerPrompt('cancel');
    await flow;
  });

  it('removes the ticked lines in one single call on one click', async () => {
    await runAnswering('remove');
    expect(ops.scrubMetadata).toHaveBeenCalledTimes(1);
    expect(ops.scrubMetadata).toHaveBeenCalledWith('doc-1', {
      clearInfoDict: true,
      clearXmp: true,
      removeAttachments: true,
      removeComments: true,
      remove: ['comments', 'attachments'],
    });
  });

  it('follows the attorney’s ticks', async () => {
    await runAnswering('remove', ['comments', 'bookmarks']);
    expect(ops.scrubMetadata).toHaveBeenCalledWith('doc-1', {
      clearInfoDict: true,
      clearXmp: true,
      removeAttachments: true,
      removeComments: false,
      remove: ['attachments', 'bookmarks'],
    });
  });

  it('changes nothing when cancelled', async () => {
    const receipts = await runAnswering('cancel');
    expect(ops.scrubMetadata).not.toHaveBeenCalled();
    expect(receipts).toEqual([]);
  });

  it('runs straight away when there is nothing to list', async () => {
    ops.inspectHidden.mockResolvedValueOnce(NOTHING_FOUND);
    await removeHiddenInformationFrom('doc-1', async (work) => work());
    expect(ops.scrubMetadata).toHaveBeenCalledWith('doc-1', {
      clearInfoDict: true,
      clearXmp: true,
      removeAttachments: false,
      removeComments: false,
      remove: [],
    });
  });

  it('puts the full receipt, with what was kept, in the strip after the run', async () => {
    await runAnswering('remove');
    const shown = useDocumentPromptStore.getState().prompt;
    expect(shown?.details).toContain('Removed: Document properties (Author)');
    expect(shown?.details).toContain(
      'Kept: Bookmarks (3) – readers of the file can use these, so they stay unless you check them.'
    );
    // The conclusion is not one more line to scroll to.
    expect(shown?.conclusion).toBe(PROOF);
    expect(shown?.details).not.toContain(PROOF);
    expect(shown?.checklist).toBeUndefined();
    expect(shown?.choices.map((choice) => choice.label)).toEqual(['Close']);
  });

  it('leads with what was removed when no page had to be drawn to prove it', async () => {
    const { proof: _proof, ...unproved } = DETAIL;
    ops.inspectHidden.mockResolvedValueOnce(NOTHING_FOUND);
    ops.scrubMetadata.mockResolvedValueOnce({
      ...{ bytes: new Uint8Array([1]), pagesIn: 1, pagesOut: 1 },
      detail: unproved,
    });
    await removeHiddenInformationFrom('doc-1', async (work) => work());
    expect(useDocumentPromptStore.getState().prompt?.conclusion).toBe(
      'Properties and metadata were removed; nothing else hidden was found.'
    );
  });

  it('on a big document, says the page count before it even looks', async () => {
    useAppStore.setState({ sessions: [{ id: 'doc-1', pageCount: 3_000 } as DocumentSession] });
    try {
      const flow = removeHiddenInformationFrom('doc-1', async (work) => work());
      await vi.waitFor(() => expect(useDocumentPromptStore.getState().prompt).not.toBeNull());
      expect(useDocumentPromptStore.getState().prompt?.message).toBe(
        'Remove hidden information will go through 3,000 pages, so it may take a while.'
      );
      expect(ops.inspectHidden).not.toHaveBeenCalled();
      answerPrompt('cancel');
      await flow;
      expect(ops.inspectHidden).not.toHaveBeenCalled();
      expect(ops.scrubMetadata).not.toHaveBeenCalled();
    } finally {
      useAppStore.setState({ sessions: [] });
    }
  });

  it('shows where the look is, page by page, with a Cancel', async () => {
    let release: (summary: HiddenInfoSummary) => void = () => undefined;
    ops.inspectHidden.mockImplementation(
      () => new Promise<HiddenInfoSummary>((resolve) => (release = resolve))
    );
    const flow = removeHiddenInformationFrom('doc-1', async () => undefined);
    await vi.waitFor(() => expect(progress.emit).not.toBeNull());
    expect(useDocumentPromptStore.getState().prompt?.message).toBe(
      'Looking for hidden information…'
    );
    progress.emit?.({
      docId: 'doc-1',
      phase: 'Checking pages by drawing them',
      current: 12,
      total: 65,
    });
    const { prompt } = useDocumentPromptStore.getState();
    expect(prompt?.message).toBe('Checking pages by drawing them – page 12 of 65');
    expect(prompt?.choices.map((choice) => choice.label)).toEqual(['Cancel']);
    release(SUMMARY);
    await checklistIsUp();
    answerPrompt('cancel');
    await flow;
  });

  it('Cancel stops the look, changes nothing and says so', async () => {
    let fail: (error: Error) => void = () => undefined;
    ops.inspectHidden.mockImplementation(
      () => new Promise<HiddenInfoSummary>((_resolve, reject) => (fail = reject))
    );
    const flow = removeHiddenInformationFrom('doc-1', async () => undefined);
    await vi.waitFor(() => expect(progress.emit).not.toBeNull());
    answerPrompt('stop');
    await vi.waitFor(() => expect(cancelHidden).toHaveBeenCalledWith('doc-1'));
    fail(
      new Error("Error invoking remote method 'ops:inspectHidden': Stopped – nothing was changed.")
    );
    await flow;
    expect(ops.scrubMetadata).not.toHaveBeenCalled();
    expect(useAppStore.getState().notice).toBe('Stopped – nothing was changed.');
    expect(useDocumentPromptStore.getState().prompt).toBeNull();
  });

  it('lists a passage that could not be checked with its place, not as a bare line', async () => {
    const reason = 'letters piled on top of one another';
    ops.inspectHidden.mockImplementation(async () => ({
      ...SUMMARY,
      couldNotCheck: [...SUMMARY.couldNotCheck, { pages: [3], reason }],
      passages: [
        { page: 3, box: { x: 72, y: 600, width: 200, height: 14 }, reason, kind: 'piled-letters' },
      ],
    }));
    const flow = removeHiddenInformationFrom('doc-1', async () => undefined);
    await checklistIsUp();
    const { prompt } = useDocumentPromptStore.getState();
    expect(prompt?.footnotes).toEqual([
      'Could not check: the page is one picture with no text (page 5)',
    ]);
    expect(prompt?.spots).toEqual([
      {
        line: `Could not check 1 passage on page 3: ${reason}`,
        spots: [{ page: 3, box: { x: 72, y: 600, width: 200, height: 14 } }],
        redact: true,
        action: {
          id: 'passages:piled-letters',
          label: "Remove this text too – the page's picture may change slightly here",
        },
      },
    ]);
    // Unticked until the attorney says so.
    expect(useDocumentPromptStore.getState().ticked).not.toContain('passages:piled-letters');
    answerPrompt('cancel');
    await flow;
  });

  // The look takes minutes on a long document, and Undo is not stopped by it.
  it('will not mark a spot when the pages moved while the look was under way', async () => {
    const passage = { page: 3, box: { x: 72, y: 600, width: 200, height: 14 }, reason: 'x' };
    ops.inspectHidden.mockImplementation(async () => {
      applyPageMove('doc-1', { map: [2, 1, 3] });
      return { ...SUMMARY, passages: [{ ...passage, kind: 'piled-letters' }] };
    });
    const flow = removeHiddenInformationFrom('doc-1', async () => undefined);
    await checklistIsUp();
    const readOn = useDocumentPromptStore.getState().prompt?.spotsReadOn;
    if (readOn === undefined) throw new Error('The spots do not say which version they are on.');
    expect(isStillNow(readOn)).toBe(false);
    answerPrompt('cancel');
    await flow;
  });

  it('removes a passage that could not be checked only when its line is ticked', async () => {
    const reason = 'letters piled on top of one another';
    const box = { x: 72, y: 600, width: 200, height: 14 };
    ops.inspectHidden.mockImplementation(async () => ({
      ...SUMMARY,
      passages: [{ page: 3, box, reason, kind: 'piled-letters' }],
    }));
    await runAnswering('remove');
    expect(ops.scrubMetadata).toHaveBeenLastCalledWith(
      'doc-1',
      expect.not.objectContaining({ removePassages: expect.anything() })
    );
    await runAnswering('remove', ['passages:piled-letters']);
    expect(ops.scrubMetadata).toHaveBeenLastCalledWith(
      'doc-1',
      expect.objectContaining({ removePassages: [{ page: 3, box }] })
    );
  });

  it('asks even when the only thing found is a passage to look at', async () => {
    ops.inspectHidden.mockImplementation(async () => ({
      ...NOTHING_FOUND,
      passages: [
        {
          page: 3,
          box: { x: 72, y: 600, width: 200, height: 14 },
          reason: 'letters piled',
          kind: 'piled-letters',
        },
      ],
    }));
    const flow = removeHiddenInformationFrom('doc-1', async () => undefined);
    await checklistIsUp();
    expect(useDocumentPromptStore.getState().prompt?.spots).toHaveLength(1);
    answerPrompt('cancel');
    await flow;
    expect(ops.scrubMetadata).not.toHaveBeenCalled();
  });
});
