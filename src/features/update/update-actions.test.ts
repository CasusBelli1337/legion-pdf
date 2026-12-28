import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DocumentSession,
  UpdateCheckOutcome,
  UpdateInstallOutcome,
  UpdateState,
} from '@shared/types';
import { AT_REST } from '@renderer/app/at-rest.testkit';

/**
 * The renderer half of "never restart over unsaved work": the popover checks
 * the attorney's open documents BEFORE main is asked to install, because some
 * unsaved work (typed form answers, live signatures, redaction marks) lives
 * only in the renderer where main cannot see it.
 */

function session(overrides: Partial<DocumentSession> = {}): DocumentSession {
  return {
    id: 'doc-1',
    filePath: 'C:\\Matters\\Brief.pdf',
    fileName: 'Brief.pdf',
    bytes: new Uint8Array([1]),
    pageCount: 3,
    dirty: false,
    ...overrides,
  };
}

const update = {
  check: vi.fn(async (): Promise<UpdateCheckOutcome> => 'up-to-date'),
  install: vi.fn(async (): Promise<UpdateInstallOutcome> => ({ outcome: 'restarting' })),
  download: vi.fn(async () => undefined),
  getState: vi.fn(async (): Promise<UpdateState> => ({ status: 'idle' })),
  onState: vi.fn(() => () => undefined),
};
const file = {
  save: vi.fn(async () => ({ filePath: 'C:\\Matters\\Brief.pdf', bytesWritten: 1 })),
  read: vi.fn(async (docId: string) => session({ id: docId, dirty: false })),
};

vi.stubGlobal('window', { librarius: { update, file: { ...AT_REST, ...file } } });

// The viewer barrel (reached through the app's Save) pulls in pdfjs; only its
// bookkeeping exports matter here.
vi.mock('@renderer/components/viewer', () => ({
  finishPrint: vi.fn(),
  preparePrint: vi.fn(),
  forgetTabView: vi.fn(),
}));

const { checkForUpdatesFromMenu, restartAndInstall, saveAllThenRestart } =
  await import('./update-actions');
const { useAppStore } = await import('@renderer/app/store');
const { useUpdateStore } = await import('./update-store');
const { usePlacementStore } = await import('@renderer/features/signature/placement-store');

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ sessions: [], activeId: null, notice: null, error: null, busy: null });
  useUpdateStore.setState({ update: { status: 'idle' }, isOpen: false });
});

afterEach(() => {
  usePlacementStore.setState({ placements: [] });
});

describe('Restart and install', () => {
  it('asks main to install when nothing is unsaved', async () => {
    useAppStore.setState({ sessions: [session()], activeId: 'doc-1' });
    expect(await restartAndInstall()).toEqual({ kind: 'restarting' });
    expect(update.install).toHaveBeenCalledTimes(1);
  });

  it('stops before main is even asked when a document has unsaved changes', async () => {
    useAppStore.setState({ sessions: [session({ dirty: true })], activeId: 'doc-1' });
    expect(await restartAndInstall()).toEqual({ kind: 'unsaved', fileNames: ['Brief.pdf'] });
    expect(update.install).not.toHaveBeenCalled();
  });

  it('counts a live signature not yet in the file as unsaved work', async () => {
    useAppStore.setState({ sessions: [session()], activeId: 'doc-1' });
    usePlacementStore.setState({
      placements: [{ docId: 'doc-1' } as never],
    });
    const view = await restartAndInstall();
    expect(view.kind).toBe('unsaved');
    expect(update.install).not.toHaveBeenCalled();
  });

  it('passes on main refusing because its byte store still has edits', async () => {
    useAppStore.setState({ sessions: [session()], activeId: 'doc-1' });
    update.install.mockResolvedValueOnce({ outcome: 'unsaved', fileNames: ['Combined.pdf'] });
    expect(await restartAndInstall()).toEqual({ kind: 'unsaved', fileNames: ['Combined.pdf'] });
  });
});

describe('Save all and restart', () => {
  it('saves through the app Save, then restarts once everything is on disk', async () => {
    useAppStore.setState({ sessions: [session({ dirty: true })], activeId: 'doc-1' });
    expect(await saveAllThenRestart()).toEqual({ kind: 'restarting' });
    expect(file.save).toHaveBeenCalledWith('doc-1');
    expect(update.install).toHaveBeenCalledTimes(1);
  });

  it('does not restart when a save did not land, and names the document', async () => {
    useAppStore.setState({ sessions: [session({ dirty: true })], activeId: 'doc-1' });
    file.save.mockRejectedValueOnce(new Error('EBUSY: file is open in another program'));
    expect(await saveAllThenRestart()).toEqual({ kind: 'unsaved', fileNames: ['Brief.pdf'] });
    expect(update.install).not.toHaveBeenCalled();
  });
});

describe('Help › Check for Updates', () => {
  it('reports the answer as a footer notice about the app', async () => {
    useAppStore.setState({ sessions: [session()], activeId: 'doc-1' });
    await checkForUpdatesFromMenu();
    expect(useAppStore.getState().notice).toBe('Legion PDF is up to date');
    expect(useAppStore.getState().noticeDocId).toBeNull();
    expect(useAppStore.getState().error).toBeNull();
  });

  it('turns a failed check into a calm notice, never an error', async () => {
    update.check.mockRejectedValueOnce(new Error('offline'));
    await checkForUpdatesFromMenu();
    expect(useAppStore.getState().notice).toMatch(/^Could not check for updates right now/);
    expect(useAppStore.getState().error).toBeNull();
  });
});
