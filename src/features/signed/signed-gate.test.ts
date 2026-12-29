import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignatureRemoval, SignatureStatus } from '@shared/signed-pdf';
import type { DocumentSession, SaveResult, UndoResult } from '@shared/types';
import type { SignedChoice } from './signed-confirm';

const REMOVED: SignatureRemoval = {
  signatures: [
    {
      kind: 'signature',
      signer: 'Daniel R. Ashford',
      signedAt: null,
      reason: null,
      fieldName: 'Signature1',
      page: 2,
      locksFields: false,
      intact: false,
    },
  ],
  picturesRemoved: 1,
  permissionsRemoved: false,
};

function session(overrides: Partial<DocumentSession> = {}): DocumentSession {
  return {
    id: 'doc-1',
    filePath: 'C:\\Matters\\Ashford\\Settlement - signed.pdf',
    fileName: 'Settlement - signed.pdf',
    bytes: new Uint8Array([1, 2, 3]),
    pageCount: 2,
    dirty: true,
    ...overrides,
  };
}

let status: SignatureStatus;
let saveAsAnswers: Array<SaveResult | null>;
let top = 4;
const file = {
  undoState: vi.fn(async () => ({ canUndo: true, canRedo: false, undoMark: top })),
  signatures: vi.fn(async () => status),
  undo: vi.fn(async (): Promise<UndoResult> => ({
    applied: true,
    canUndo: true,
    canRedo: true,
    undoMark: 4,
    tag: 'exhibit:A',
  })),
  read: vi.fn(async () => session({ dirty: false })),
  saveAs: vi.fn(async () => saveAsAnswers.shift() ?? null),
};
vi.stubGlobal('window', { librarius: { file } });

let answers: SignedChoice[];
const askAboutSignature = vi.fn(async () => answers.shift() ?? 'cancel');
vi.mock('./signed-confirm-host', () => ({ askAboutSignature }));
const saveActiveAs = vi.fn(async () => undefined);
vi.mock('@renderer/app/document-actions', () => ({ saveActiveAs }));

const redactionGate = vi.fn(async (_docId: string) => true);
vi.mock('@renderer/app/save-gates', () => ({
  redactionGate: (docId: string) => redactionGate(docId),
}));

const { afterSignedChange, signedSaveGate } = await import('./signed-gate');
const { CHANGE_TAKEN_BACK } = await import('./signed-messages');
const { hasAnswered, useSignedStore } = await import('./signed-store');
const { useAppStore } = await import('@renderer/app/store');

const SAVED: SaveResult = { filePath: 'C:\\Matters\\copy.pdf', byteLength: 3, savedAt: 'now' };

beforeEach(() => {
  vi.clearAllMocks();
  status = { signatures: [], removed: REMOVED };
  answers = [];
  saveAsAnswers = [];
  useSignedStore.setState({ answered: {}, dismissed: {} });
  useAppStore.setState({ sessions: [session()], activeId: 'doc-1', lastHistoryEvent: null });
});

describe('after a change to a signed document', () => {
  // Taking back only what is left would report a half-made change as taken back.
  it('says so, and undoes nothing, when the change is too large to take back whole', async () => {
    answers = ['cancel'];
    file.undoState.mockResolvedValueOnce({
      canUndo: true,
      canRedo: false,
      undoMark: 6,
      lostMark: 5,
    } as never);
    await expect(afterSignedChange('doc-1', 4)).rejects.toThrow(
      /close this document without saving/
    );
    expect(file.undo).not.toHaveBeenCalled();
  });

  it('asks nothing when the change removed no signature', async () => {
    status = { signatures: [], removed: null };
    await afterSignedChange('doc-1', 4);
    expect(askAboutSignature).not.toHaveBeenCalled();
    expect(hasAnswered('doc-1')).toBe(false);
  });

  it('"Change anyway" keeps the change and is never asked again', async () => {
    answers = ['anyway'];
    await afterSignedChange('doc-1', 4);
    await afterSignedChange('doc-1', 5);
    expect(askAboutSignature).toHaveBeenCalledTimes(1);
    expect(askAboutSignature).toHaveBeenCalledWith('change', REMOVED);
    expect(file.undo).not.toHaveBeenCalled();
  });

  it('"Cancel" undoes the change, refreshes the tab, and reports it', async () => {
    answers = ['cancel'];
    await expect(afterSignedChange('doc-1', 4)).rejects.toThrow(CHANGE_TAKEN_BACK);
    expect(file.undo).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().sessions[0]?.dirty).toBe(false);
    expect(useAppStore.getState().lastHistoryEvent).toMatchObject({
      docId: 'doc-1',
      direction: 'undo',
      tag: 'exhibit:A',
    });
    // Not an answer: the next change to the still-signed document asks again.
    expect(hasAnswered('doc-1')).toBe(false);
  });

  it('"Save a copy" saves under a new name and keeps the change', async () => {
    answers = ['copy'];
    saveAsAnswers = [SAVED];
    await afterSignedChange('doc-1', 4);
    expect(file.saveAs).toHaveBeenCalledWith('doc-1');
    expect(file.undo).not.toHaveBeenCalled();
    expect(hasAnswered('doc-1')).toBe(true);
  });

  it('"Save a copy" writes nothing until the redaction marks have been asked about', async () => {
    answers = ['copy', 'cancel'];
    redactionGate.mockImplementationOnce(async () => {
      // Of the version the change made: applying marks to any other is refused.
      expect(file.read).toHaveBeenCalledTimes(1);
      return false;
    });
    await expect(afterSignedChange('doc-1', 4)).rejects.toThrow(CHANGE_TAKEN_BACK);
    expect(redactionGate).toHaveBeenCalledWith('doc-1');
    expect(file.saveAs).not.toHaveBeenCalled();
  });

  it('asks again when the Save As dialog is backed out of', async () => {
    answers = ['copy', 'cancel'];
    saveAsAnswers = [null];
    await expect(afterSignedChange('doc-1', 4)).rejects.toThrow(CHANGE_TAKEN_BACK);
    expect(askAboutSignature).toHaveBeenCalledTimes(2);
    expect(file.undo).toHaveBeenCalledTimes(1);
  });

  it('asks nothing when the status cannot be read', async () => {
    file.signatures.mockRejectedValueOnce(new Error('gone'));
    await afterSignedChange('doc-1', 4);
    expect(askAboutSignature).not.toHaveBeenCalled();
  });
});

describe('the save gate', () => {
  it('lets an unsigned document save without a question', async () => {
    status = { signatures: [], removed: null };
    expect(await signedSaveGate('doc-1')).toBe(true);
    expect(askAboutSignature).not.toHaveBeenCalled();
  });

  it('lets a still-signed, unchanged document save: the bytes are the signed ones', async () => {
    status = { signatures: REMOVED.signatures, removed: null };
    expect(await signedSaveGate('doc-1')).toBe(true);
    expect(askAboutSignature).not.toHaveBeenCalled();
  });

  it('asks before a changed document is saved over the signed file', async () => {
    answers = ['anyway'];
    expect(await signedSaveGate('doc-1')).toBe(true);
    expect(askAboutSignature).toHaveBeenCalledWith('save', REMOVED);
    expect(await signedSaveGate('doc-1')).toBe(true);
    expect(askAboutSignature).toHaveBeenCalledTimes(1);
  });

  it('"Cancel" stops the save and leaves the question open', async () => {
    answers = ['cancel'];
    expect(await signedSaveGate('doc-1')).toBe(false);
    expect(hasAnswered('doc-1')).toBe(false);
  });

  it('"Save a copy" stops this save and raises Save As in its place', async () => {
    vi.useFakeTimers();
    answers = ['copy'];
    expect(await signedSaveGate('doc-1')).toBe(false);
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    expect(saveActiveAs).toHaveBeenCalledTimes(1);
    expect(hasAnswered('doc-1')).toBe(true);
  });

  it('asks nothing of a document with no file to write over', async () => {
    useAppStore.setState({ sessions: [session({ filePath: null })] });
    expect(await signedSaveGate('doc-1')).toBe(true);
    expect(askAboutSignature).not.toHaveBeenCalled();
  });

  it('is not asked again once the change was answered', async () => {
    answers = ['anyway'];
    await afterSignedChange('doc-1', 4);
    expect(await signedSaveGate('doc-1')).toBe(true);
    expect(askAboutSignature).toHaveBeenCalledTimes(1);
  });
});

describe('where the question is asked from', () => {
  it('trackChange – the path both op runners share – asks once a change has landed', async () => {
    const { trackChange } = await import('@renderer/features/undo/undo-offer');
    answers = ['cancel'];
    top = 4;
    const change = trackChange('doc-1', async () => {
      top = 5;
      return 'Stamped Exhibit A on page 1.';
    });
    await expect(change).rejects.toThrow(CHANGE_TAKEN_BACK);
    expect(askAboutSignature).toHaveBeenCalledWith('change', REMOVED);
  });

  it('a tracked step that changed nothing asks nothing', async () => {
    const { trackChange } = await import('@renderer/features/undo/undo-offer');
    top = 4;
    await trackChange('doc-1', async () => 'Extracted pages 1-2 into a new document.');
    expect(askAboutSignature).not.toHaveBeenCalled();
  });
});
