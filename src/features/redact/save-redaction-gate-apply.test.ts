/**
 * The save-time gate's "Apply redactions now" answer against the real app
 * wiring — the audit-critical file.
 *
 * Redaction produces a NEW document and never touches the source. So the one
 * thing these tests exist to prove is that "Apply redactions now" at save time
 * sends the REDACTED document to the location dialog, and that the unredacted
 * source is never written anywhere in its place. The gate's other answers are
 * in save-redaction-gate.test.ts.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProgressEvent } from '@shared/types';
import type { RedactionGateChoice } from './redact-consent';
import {
  fakeBridge,
  mark,
  markThis,
  openIds,
  REDACTED_ID,
  SAVE_RESULT,
  SOURCE_ID,
  startWithTheSourceOpen,
} from './save-redaction-gate.testkit';

// pdfjs is the renderer's last proof; the proof itself is tested in
// pdfjs-proof.test.ts. Here it only has to answer "nothing survived" — an
// image-only rebuilt page, which is what a redaction produces.
const readPageTextBoxes = vi.fn(async (_bytes: Uint8Array, pages: readonly number[]) =>
  pages.map((page) => ({ page, boxes: [] }))
);
vi.mock('./page-text-boxes', () => ({
  readPageTextBoxes: (bytes: Uint8Array, pages: readonly number[]) =>
    readPageTextBoxes(bytes, pages),
}));

// The dialog is React DOM on a real document; the ANSWER is what matters here.
const askAtSave = vi.fn(
  async (_count: number, _pages: number): Promise<RedactionGateChoice> => 'cancel'
);
const closeRedactConfirm = vi.fn();
const reportRedactProgress = vi.fn();
vi.mock('./redact-confirm-host', () => ({
  askToDestroy: vi.fn(),
  askAtSave: (count: number, pages: number) => askAtSave(count, pages),
  reportRedactProgress: (event: ProgressEvent | null) => reportRedactProgress(event),
  closeRedactConfirm: () => closeRedactConfirm(),
}));

const { redactionGateFor } = await import('./save-redaction-gate');
const { useAppStore } = await import('@renderer/app/store');
const { useRedactionStore } = await import('./redaction-store');
const { usePageMoveNotes } = await import('@renderer/features/page-moves/notes-store');
const { usePlacementStore } = await import('@renderer/features/signature/placement-store');
const { REDACTED_COPY_NOT_SAVED } = await import('./redact-messages');
const { CANCELLED, answerPrompt, useDocumentPromptStore } =
  await import('@renderer/features/organize/document-prompt');

const { file, redact, onProgress, stopProgress, progress } = fakeBridge();
vi.stubGlobal('window', { librarius: { file, redact, onProgress } });

beforeEach(() => {
  vi.clearAllMocks();
  progress.callback = null;
  askAtSave.mockResolvedValue('cancel');
  startWithTheSourceOpen();
});

describe('applying the redactions during a save', () => {
  beforeEach(() => {
    markThis(SOURCE_ID, [mark('a', 3), mark('b', 3)]);
    askAtSave.mockResolvedValue('apply');
  });

  it('destroys the marked content on the document being saved', async () => {
    await redactionGateFor(SOURCE_ID);
    expect(redact.apply).toHaveBeenCalledWith(
      SOURCE_ID,
      expect.objectContaining({ dpi: 300, reOcr: true, verifyStrings: ['Social Security'] })
    );
  });

  /** The whole point: the file that leaves the building is the redacted one. */
  it('sends the REDACTED document to the location dialog, under a name nobody can mix up', async () => {
    await redactionGateFor(SOURCE_ID);
    expect(file.saveAs).toHaveBeenCalledTimes(1);
    expect(file.saveAs).toHaveBeenCalledWith(REDACTED_ID, 'Deposition (redacted).pdf');
  });

  /** The failure this whole lane exists to prevent. */
  it('never writes the unredacted source anywhere', async () => {
    await redactionGateFor(SOURCE_ID);
    expect(file.save).not.toHaveBeenCalled();
    expect(file.saveAs).not.toHaveBeenCalledWith(SOURCE_ID, expect.anything());
  });

  it('stops the save that raised it, so nothing overwrites the redacted copy', async () => {
    expect(await redactionGateFor(SOURCE_ID)).toBe(false);
  });

  it('leaves the source open, unredacted, and still unsaved', async () => {
    await redactionGateFor(SOURCE_ID);
    const source = useAppStore.getState().sessions.find((item) => item.id === SOURCE_ID);
    expect(openIds()).toContain(SOURCE_ID);
    expect(source?.dirty).toBe(true);
    expect(source?.filePath).toBe('C:\\Matters\\Deposition.pdf');
  });

  it('opens the redacted document in its own tab', async () => {
    await redactionGateFor(SOURCE_ID);
    expect(openIds()).toContain(REDACTED_ID);
  });

  it('says on the copy that a signature waiting on the original is not on it', async () => {
    const signature = {
      id: 's',
      label: 'S',
      filePath: '/s.png',
      widthPx: 3,
      heightPx: 1,
      createdAt: '',
    };
    usePlacementStore.getState().place(SOURCE_ID, signature, 1, { x: 1, y: 1 });
    await redactionGateFor(SOURCE_ID);
    expect(usePageMoveNotes.getState().notes[REDACTED_ID]?.[0]).toContain(
      'is not on this redacted copy'
    );
    usePlacementStore.getState().clearDocument(SOURCE_ID);
  });

  it('says which file was saved and which one was not', async () => {
    await redactionGateFor(SOURCE_ID);
    const notice = useAppStore.getState().notice ?? '';
    expect(notice).toContain('Deposition (redacted).pdf');
    expect(notice).toContain('still open, unredacted, and was not saved');
  });

  // Backing out of the location dialog is never a silent save.
  it('says so plainly when the location dialog is cancelled', async () => {
    file.saveAs.mockResolvedValueOnce(null);
    await redactionGateFor(SOURCE_ID);

    expect(useAppStore.getState().notice).toBe(REDACTED_COPY_NOT_SAVED);
    expect(file.save).not.toHaveBeenCalled();
  });

  it('saves nothing when the redaction cannot be verified', async () => {
    redact.apply.mockRejectedValueOnce(new Error('Page 3 could not be rebuilt.'));
    expect(await redactionGateFor(SOURCE_ID)).toBe(false);

    expect(file.saveAs).not.toHaveBeenCalled();
    expect(file.save).not.toHaveBeenCalled();
    expect(useAppStore.getState().error).toContain('Page 3 could not be rebuilt.');
  });

  it('keeps the dialog moving while the pages are rebuilt, then unsubscribes', async () => {
    await redactionGateFor(SOURCE_ID);
    expect(onProgress).toHaveBeenCalledWith('redact:progress', expect.any(Function));
    expect(stopProgress).toHaveBeenCalledTimes(1);

    const event: ProgressEvent = {
      docId: SOURCE_ID,
      phase: 'Rebuilding page',
      current: 2,
      total: 3,
    };
    progress.callback?.(event);
    expect(reportRedactProgress).toHaveBeenCalledWith(event);

    reportRedactProgress.mockClear();
    progress.callback?.({ ...event, docId: 'doc-other' });
    expect(reportRedactProgress).not.toHaveBeenCalled();
  });

  it('takes the dialog down before the location dialog opens', async () => {
    const order: string[] = [];
    closeRedactConfirm.mockImplementation(() => order.push('dialog-closed'));
    file.saveAs.mockImplementationOnce(async () => {
      order.push('save-as');
      return SAVE_RESULT;
    });

    await redactionGateFor(SOURCE_ID);
    expect(order[0]).toBe('dialog-closed');
    expect(order).toContain('save-as');
    expect(order.indexOf('dialog-closed')).toBeLessThan(order.indexOf('save-as'));
  });
});

describe('applying the redactions during a save, on a long document', () => {
  beforeEach(() => {
    markThis(SOURCE_ID, [mark('a', 3)]);
    askAtSave.mockResolvedValue('apply');
    const [source] = useAppStore.getState().sessions;
    if (source !== undefined) useAppStore.setState({ sessions: [{ ...source, pageCount: 2_400 }] });
  });

  async function headsUp(): Promise<string | undefined> {
    await vi.waitFor(() => expect(useDocumentPromptStore.getState().prompt).not.toBeNull());
    return useDocumentPromptStore.getState().prompt?.message;
  }

  it('takes the answered dialog off the strip that asks, and destroys nothing on Cancel', async () => {
    const saving = redactionGateFor(SOURCE_ID);
    expect(await headsUp()).toBe(
      'Applying the redactions will go through 2,400 pages, so it may take a while.'
    );
    expect(closeRedactConfirm).toHaveBeenCalled();
    expect(reportRedactProgress).not.toHaveBeenCalled();
    answerPrompt(CANCELLED);

    expect(await saving).toBe(false);
    expect(redact.apply).not.toHaveBeenCalled();
    expect(file.saveAs).not.toHaveBeenCalled();
    expect(file.save).not.toHaveBeenCalled();
  });

  // A stop is not a failure: the footer must not say the redaction "could not be applied".
  it('says it stopped, not that it failed, on Cancel – even after an earlier failure', async () => {
    useRedactionStore.getState().failRun('Page 3 could not be rebuilt.');
    useAppStore.setState({ error: null, notice: null });
    const saving = redactionGateFor(SOURCE_ID);
    await headsUp();
    answerPrompt(CANCELLED);
    await saving;

    expect(useAppStore.getState().notice).toBe('Stopped – nothing was changed.');
    expect(useAppStore.getState().error).toBeNull();
  });

  it('brings the readout back and runs once the attorney goes on', async () => {
    const saving = redactionGateFor(SOURCE_ID);
    await headsUp();
    answerPrompt('go-on');
    await saving;

    expect(reportRedactProgress).toHaveBeenCalledWith(null);
    expect(redact.apply).toHaveBeenCalledTimes(1);
    expect(file.saveAs).toHaveBeenCalledWith(REDACTED_ID, 'Deposition (redacted).pdf');
  });
});
