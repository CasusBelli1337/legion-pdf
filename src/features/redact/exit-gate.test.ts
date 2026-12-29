/**
 * The exit gate against the real app wiring: "Apply redactions first" makes a
 * redacted COPY in its own tab and stops the print (or export, or send), and
 * the footer says where that copy is. The marked source never leaves.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession, OpResult, RedactVerifyResult, RedactionBox } from '@shared/types';
import type { ExitChoice } from './exit-consent';

vi.mock('./page-text-boxes', () => ({
  readPageTextBoxes: vi.fn(async (_bytes: Uint8Array, pages: readonly number[]) =>
    pages.map((page) => ({ page, boxes: [] }))
  ),
}));

const askAtExit = vi.fn(async (): Promise<ExitChoice> => 'cancel');
vi.mock('./redact-confirm-host', () => ({
  askAtExit: () => askAtExit(),
  reportRedactProgress: vi.fn(),
  closeRedactConfirm: vi.fn(),
}));

const { exitGateFor } = await import('./exit-gate');
const { useRedactionStore } = await import('./redaction-store');
const { useAppStore } = await import('@renderer/app/store');
const { CANCELLED, answerPrompt, useDocumentPromptStore } =
  await import('@renderer/features/organize/document-prompt');

const SOURCE_ID = 'doc-1';
const REDACTED_ID = 'doc-redacted';

const RECEIPT: RedactVerifyResult = {
  verified: true,
  pagesRebuilt: [1],
  instancesDestroyed: 1,
  survivingStrings: [],
  terms: [],
  docId: REDACTED_ID,
};

function session(id: string): DocumentSession {
  return {
    id,
    filePath: null,
    fileName: `${id}.pdf`,
    bytes: new Uint8Array([1]),
    pageCount: 1,
    dirty: false,
    revision: 0,
  };
}

const redact = {
  apply: vi.fn(async (): Promise<OpResult<RedactVerifyResult>> => ({
    bytes: new Uint8Array([9]),
    pagesIn: 1,
    pagesOut: 1,
    detail: RECEIPT,
  })),
  verify: vi.fn(async () => RECEIPT),
};
const file = { read: vi.fn(async (docId: string) => session(docId)), close: vi.fn() };
const onProgress = vi.fn(() => () => undefined);
vi.stubGlobal('window', { librarius: { redact, file, onProgress } });

const MARK: RedactionBox = { id: 'm', page: 1, rect: { x: 1, y: 1, width: 10, height: 10 } };

beforeEach(() => {
  vi.clearAllMocks();
  useRedactionStore.setState({ docId: SOURCE_ID, marks: [MARK], reOcr: false });
  useAppStore.setState({
    sessions: [session(SOURCE_ID)],
    activeId: SOURCE_ID,
    notice: null,
    error: null,
  });
});

describe('a marked document asked to print', () => {
  it('prints unredacted only when the attorney says so', async () => {
    askAtExit.mockResolvedValueOnce('leave');
    expect(await exitGateFor(SOURCE_ID, 'print')).toBe(true);
    expect(redact.apply).not.toHaveBeenCalled();
  });

  it('applies first into a new tab, stops the print, and says where the copy is', async () => {
    askAtExit.mockResolvedValueOnce('apply');
    expect(await exitGateFor(SOURCE_ID, 'print')).toBe(false);
    expect(redact.apply).toHaveBeenCalledWith(
      SOURCE_ID,
      expect.objectContaining({ boxes: [MARK], keepQuotingComments: false })
    );
    expect(useAppStore.getState().sessions.map((item) => item.id)).toContain(REDACTED_ID);
    expect(useAppStore.getState().notice).toBe(
      'The redacted copy is open in its own tab. Print it from there.'
    );
  });

  it('says it stopped, not that it failed, when the long-document heads-up is cancelled', async () => {
    askAtExit.mockResolvedValueOnce('apply');
    useAppStore.setState({ sessions: [{ ...session(SOURCE_ID), pageCount: 2_400 }] });
    const printing = exitGateFor(SOURCE_ID, 'print');
    await vi.waitFor(() => expect(useDocumentPromptStore.getState().prompt).not.toBeNull());
    answerPrompt(CANCELLED);

    expect(await printing).toBe(false);
    expect(redact.apply).not.toHaveBeenCalled();
    expect(useAppStore.getState().notice).toBe('Stopped – nothing was changed.');
    expect(useAppStore.getState().error).toBeNull();
  });

  it('says so loudly when the redaction could not be applied', async () => {
    askAtExit.mockResolvedValueOnce('apply');
    redact.apply.mockRejectedValueOnce(
      new Error('The redaction was NOT applied: page 1 still carries text')
    );
    expect(await exitGateFor(SOURCE_ID, 'export')).toBe(false);
    expect(useAppStore.getState().error).toContain('NOT applied');
  });
});
