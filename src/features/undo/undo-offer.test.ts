import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession, UndoState } from '@shared/types';

function session(overrides: Partial<DocumentSession> = {}): DocumentSession {
  return {
    id: 'doc-1',
    filePath: 'C:\\Matters\\Ashford Depo.pdf',
    fileName: 'Ashford Depo.pdf',
    bytes: new Uint8Array([1, 2, 3]),
    pageCount: 12,
    dirty: true,
    ...overrides,
  };
}

/** The history's top step, as the main process would report it. */
let top: number | undefined;
const file = {
  undoState: vi.fn(async (): Promise<UndoState> => ({
    canUndo: top !== undefined,
    canRedo: false,
    undoMark: top,
  })),
};
vi.stubGlobal('window', { librarius: { file } });

const { isOfferLive, offerUndo, trackChange, useUndoOffer } = await import('./undo-offer');
const { useAppStore } = await import('@renderer/app/store');

/** A change landing the way both op runners land one: tracked, refreshed, receipted. */
async function land(receipt: string, addsStep: boolean): Promise<void> {
  await trackChange('doc-1', async () => {
    if (addsStep) top = (top ?? 0) + 1;
    return receipt;
  });
  useAppStore.getState().replaceSession(session());
  useAppStore.getState().setNotice(receipt, 'doc-1');
  offerUndo('doc-1', receipt);
}

const live = (): boolean => isOfferLive(useUndoOffer.getState().offer, useAppStore.getState());

beforeEach(() => {
  top = 4;
  vi.clearAllMocks();
  useUndoOffer.setState({ offer: null, measured: null });
  useAppStore.setState({
    sessions: [session()],
    activeId: 'doc-1',
    notice: null,
    noticeDocId: null,
    busy: null,
  });
});

describe('when the footer offers Undo', () => {
  it('offers it for a change that added a step, naming that step and the one before', async () => {
    await land('Deleted 3 pages. 9 left.', true);
    expect(useUndoOffer.getState().offer).toMatchObject({ docId: 'doc-1', mark: 5, priorMark: 4 });
    expect(live()).toBe(true);
  });

  // "No file was chosen, so nothing changed": an Undo here would take back the
  // change BEFORE it, which is exactly what the attorney did not ask for.
  it('offers nothing when the work added no step', async () => {
    await land('No file was chosen, so nothing changed.', false);
    expect(useUndoOffer.getState().offer).toBeNull();
  });

  it('offers nothing when the history could not be read', async () => {
    file.undoState.mockRejectedValueOnce(new Error('No open document with id doc-1.'));
    await land('Turned 1 page clockwise.', true);
    expect(useUndoOffer.getState().offer).toBeNull();
  });

  it('offers nothing when the work failed', async () => {
    await expect(
      trackChange('doc-1', async () => Promise.reject(new Error('The file is damaged.')))
    ).rejects.toThrow('damaged');
    offerUndo('doc-1', 'Turned 1 page clockwise.');
    expect(useUndoOffer.getState().offer).toBeNull();
  });
});

describe('when the Undo goes away', () => {
  beforeEach(async () => {
    await land('Deleted 3 pages. 9 left.', true);
  });

  it('goes when the document changes again – an edit, an undo, a redo or a save', () => {
    useAppStore.getState().replaceSession(session({ pageCount: 10 }));
    expect(live()).toBe(false);
  });

  it('goes when the footer line is about something else', () => {
    useAppStore.getState().setNotice('Change undone.', 'doc-1');
    expect(live()).toBe(false);
  });

  it('hides while the app is busy with the next job', () => {
    useAppStore.getState().setBusy('Turning pages');
    expect(live()).toBe(false);
  });

  it('is not shown under another document', () => {
    useAppStore.setState({ activeId: 'doc-2' });
    expect(live()).toBe(false);
  });

  it('is never live without an offer', () => {
    expect(isOfferLive(null, useAppStore.getState())).toBe(false);
  });
});
