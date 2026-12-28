import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession } from '@shared/types';
import { useAppStore } from '@renderer/app/store';
import { CANCELLED, answerPrompt, useDocumentPromptStore } from './document-prompt';
import { clearedForLongJob, pageCountOf } from './long-job';
import { flattenDocumentWith } from './organize-actions';

async function stripIsUp(): Promise<void> {
  await vi.waitFor(() => expect(useDocumentPromptStore.getState().prompt).not.toBeNull());
}

afterEach(() => answerPrompt(CANCELLED));

describe('clearedForLongJob', () => {
  it('starts a job on a small document without asking', async () => {
    await expect(clearedForLongJob('doc-1', 1_999, 'The export')).resolves.toBe(true);
    expect(useDocumentPromptStore.getState().prompt).toBeNull();
  });

  it('says the page count in the strip and goes on when the attorney does', async () => {
    const cleared = clearedForLongJob('doc-1', 12_345, 'Remove hidden information');
    await stripIsUp();
    const prompt = useDocumentPromptStore.getState().prompt;
    expect(prompt?.docId).toBe('doc-1');
    expect(prompt?.message).toBe(
      'Remove hidden information will go through 12,345 pages, so it may take a while.'
    );
    answerPrompt('go-on');
    await expect(cleared).resolves.toBe(true);
  });

  it('starts nothing when the attorney cancels', async () => {
    const cleared = clearedForLongJob('doc-1', 2_000, 'The export');
    await stripIsUp();
    answerPrompt(CANCELLED);
    await expect(cleared).resolves.toBe(false);
  });
});

describe('pageCountOf', () => {
  it("reads an open document's pages from the store, and 0 for one that is not open", () => {
    const session = { id: 'doc-7', pageCount: 4_200 } as DocumentSession;
    useAppStore.setState({ sessions: [session] });
    expect(pageCountOf('doc-7')).toBe(4_200);
    expect(pageCountOf('doc-8')).toBe(0);
  });
});

describe('a whole-document job behind the gate (Flatten)', () => {
  const flatten = vi.fn(async () => ({
    bytes: new Uint8Array([1]),
    pagesIn: 2_400,
    pagesOut: 2_400,
    detail: { annotationsFlattened: 3, notesRemoved: 0, linksKept: 0 },
  }));
  vi.stubGlobal('window', { librarius: { ops: { flatten } } });

  function openLong(): void {
    useAppStore.setState({ sessions: [{ id: 'doc-9', pageCount: 2_400 } as DocumentSession] });
  }

  it('asks first on a long document and starts nothing when the attorney cancels', async () => {
    openLong();
    const run = vi.fn(async (work: () => Promise<string>) => work());
    const started = flattenDocumentWith('doc-9', run);
    await stripIsUp();
    expect(useDocumentPromptStore.getState().prompt?.message).toBe(
      'Flattening markups and form fields will go through 2,400 pages, so it may take a while.'
    );
    answerPrompt(CANCELLED);
    await started;
    expect(run).not.toHaveBeenCalled();
    expect(flatten).not.toHaveBeenCalled();
  });

  it('runs through the caller’s runner once the attorney goes on', async () => {
    openLong();
    const run = vi.fn(async (work: () => Promise<string>) => work());
    const started = flattenDocumentWith('doc-9', run);
    await stripIsUp();
    answerPrompt('go-on');
    await started;
    expect(run).toHaveBeenCalledTimes(1);
    expect(flatten).toHaveBeenCalledWith('doc-9', {});
  });
});
