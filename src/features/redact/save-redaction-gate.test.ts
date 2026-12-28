/**
 * The save-time gate against the real app wiring: the answers that destroy
 * nothing. A save with nothing marked never raises it, "Save without redacting"
 * lets the save through with every mark left in place, Cancel saves nothing at
 * all, and the redacted copy never borrows the source's name.
 *
 * The audit-critical answer, "Apply redactions now" (the REDACTED document goes
 * to the location dialog and the unredacted source is never written in its
 * place), is proved in save-redaction-gate-apply.test.ts.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProgressEvent } from '@shared/types';
import type { RedactionGateChoice } from './redact-consent';
import {
  fakeBridge,
  mark,
  markThis,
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

const { redactedCopyName, redactionGateFor } = await import('./save-redaction-gate');
const { useRedactionStore } = await import('./redaction-store');

const { file, redact, onProgress, progress } = fakeBridge();
vi.stubGlobal('window', { librarius: { file, redact, onProgress } });

beforeEach(() => {
  vi.clearAllMocks();
  progress.callback = null;
  askAtSave.mockResolvedValue('cancel');
  startWithTheSourceOpen();
});

describe('a save with nothing marked', () => {
  it('never raises the gate', async () => {
    expect(await redactionGateFor(SOURCE_ID)).toBe(true);
    expect(askAtSave).not.toHaveBeenCalled();
  });

  // Marks belong to ONE document; another file's marks must never stop this save.
  it('ignores marks that belong to a different document', async () => {
    markThis('doc-other', [mark('a', 3)]);
    expect(await redactionGateFor(SOURCE_ID)).toBe(true);
    expect(askAtSave).not.toHaveBeenCalled();
  });
});

describe('saving without redacting', () => {
  it('lets the save through and destroys nothing', async () => {
    markThis(SOURCE_ID, [mark('a', 3), mark('b', 7)]);
    askAtSave.mockResolvedValueOnce('save-anyway');

    expect(await redactionGateFor(SOURCE_ID)).toBe(true);
    expect(redact.apply).not.toHaveBeenCalled();
    expect(file.saveAs).not.toHaveBeenCalled();
  });

  it('leaves every mark where it was, ready to apply later', async () => {
    markThis(SOURCE_ID, [mark('a', 3), mark('b', 7)]);
    askAtSave.mockResolvedValueOnce('save-anyway');
    await redactionGateFor(SOURCE_ID);

    expect(useRedactionStore.getState().marks).toHaveLength(2);
  });
});

describe('cancelling the gate', () => {
  it('saves nothing at all', async () => {
    markThis(SOURCE_ID, [mark('a', 3)]);
    askAtSave.mockResolvedValueOnce('cancel');

    expect(await redactionGateFor(SOURCE_ID)).toBe(false);
    expect(redact.apply).not.toHaveBeenCalled();
    expect(file.save).not.toHaveBeenCalled();
    expect(file.saveAs).not.toHaveBeenCalled();
    expect(useRedactionStore.getState().marks).toHaveLength(1);
  });
});

describe('naming the redacted copy', () => {
  it('never hands back the source document’s own name', () => {
    expect(redactedCopyName('Deposition.pdf')).toBe('Deposition (redacted).pdf');
    expect(redactedCopyName('Smith v. Jones - Ex 4.PDF')).toBe(
      'Smith v. Jones - Ex 4 (redacted).PDF'
    );
    expect(redactedCopyName('Untitled')).toBe('Untitled (redacted)');
  });
});
