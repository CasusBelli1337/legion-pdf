/**
 * Centurion's approved stamp tools on a long document: the main process runs
 * them the moment the approval arrives, so the heads-up is asked in the strip
 * BEFORE the approval is sent, and Cancel answers the card "Stopped" instead.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CenturionToolDecision, DocumentSession } from '@shared/types';

const toolDecision = vi.fn(
  async (_requestId: string, _cardId: string, _decision: CenturionToolDecision) => undefined
);
vi.stubGlobal('window', { librarius: { ai: { toolDecision } } });
// The readers the other tools use load pdf.js, which needs a browser; these tests never reach them.
vi.mock('@renderer/lib/extract-text', () => ({ extractDocumentText: vi.fn() }));
vi.mock('@renderer/features/esign/anchor-placement', () => ({ applySignatureFields: vi.fn() }));
vi.mock('./redaction-handshake', () => ({ markSuggestedTerms: vi.fn() }));

const { decideTool } = await import('./centurion-actions');
const { clearedToApprove } = await import('./tool-long-job');
const { blankThread, useCenturionStore } = await import('./centurion-store');
const { useAppStore } = await import('@renderer/app/store');
const { CANCELLED, answerPrompt, useDocumentPromptStore } =
  await import('@renderer/features/organize/document-prompt');

type Card = Parameters<typeof decideTool>[0];

const DOC = 'doc-1';
const BATES = { prefix: 'ASHGROVE', startNumber: 1, padWidth: 6, position: 'bottom-right' };

function card(name: Card['name'], input: unknown): Card {
  return {
    kind: 'card',
    id: 'card-1',
    requestId: 'req-1',
    name,
    summary: '',
    input,
    status: 'pending',
    result: null,
  };
}

function openDocument(pageCount: number): void {
  const session: DocumentSession = {
    id: DOC,
    filePath: null,
    fileName: 'Production.pdf',
    bytes: new Uint8Array([1]),
    pageCount,
    dirty: false,
  };
  useAppStore.setState({ sessions: [session], activeId: DOC });
}

function asking(entry: Card): void {
  useCenturionStore.setState({
    askingDocId: DOC,
    threads: { [DOC]: { ...blankThread(), entries: [entry] } },
  });
}

function cardNow(): Card | undefined {
  const entry = useCenturionStore.getState().threads[DOC]?.entries[0];
  return entry?.kind === 'card' ? entry : undefined;
}

async function headsUp(): Promise<string | undefined> {
  await vi.waitFor(() => expect(useDocumentPromptStore.getState().prompt).not.toBeNull());
  return useDocumentPromptStore.getState().prompt?.message;
}

beforeEach(() => {
  vi.clearAllMocks();
  answerPrompt(CANCELLED);
});

describe('approving a Centurion stamp tool on a long document', () => {
  it('asks in the strip before the approval leaves, and sends it on Go on', async () => {
    openDocument(2_400);
    asking(card('applyBates', BATES));
    const deciding = decideTool(card('applyBates', BATES), true, null);
    expect(await headsUp()).toBe(
      'Bates numbering will go through 2,400 pages, so it may take a while.'
    );
    expect(toolDecision).not.toHaveBeenCalled();
    answerPrompt('go-on');
    await deciding;
    expect(toolDecision).toHaveBeenCalledWith('req-1', 'card-1', 'approved');
  });

  it('answers the card "Stopped" on Cancel, and nothing runs', async () => {
    openDocument(2_400);
    asking(
      card('applyWatermark', { text: 'CONFIDENTIAL', orientation: 'diagonal', opacityPct: 25 })
    );
    const deciding = decideTool(
      card('applyWatermark', { text: 'CONFIDENTIAL', orientation: 'diagonal', opacityPct: 25 }),
      true,
      null
    );
    expect(await headsUp()).toMatch(/^Applying the watermark will go through 2,400 pages/);
    answerPrompt(CANCELLED);
    await deciding;
    const stopped = 'Stopped – nothing was changed.';
    expect(toolDecision).toHaveBeenCalledWith('req-1', 'card-1', {
      verdict: 'rejected',
      detail: stopped,
    });
    expect(cardNow()).toMatchObject({ status: 'skipped', result: stopped });
  });
});

describe('clearedToApprove', () => {
  it('asks nothing for a short document', async () => {
    openDocument(1_999);
    expect(
      await clearedToApprove(card('applyPageNumbers', { position: 'bottom-center' }), DOC)
    ).toBe(true);
    expect(useDocumentPromptStore.getState().prompt).toBeNull();
  });

  it('counts only the pages the call names', async () => {
    openDocument(5_000);
    const few = { ...BATES, pages: [1, 2, 3] };
    expect(await clearedToApprove(card('applyBates', few), DOC)).toBe(true);
    expect(useDocumentPromptStore.getState().prompt).toBeNull();
  });

  it('asks nothing for a tool that is not a whole-document job', async () => {
    openDocument(5_000);
    const bookmarks = card('setBookmarks', { bookmarks: [{ title: 'Exhibit A', page: 1 }] });
    expect(await clearedToApprove(bookmarks, DOC)).toBe(true);
    expect(useDocumentPromptStore.getState().prompt).toBeNull();
  });
});
