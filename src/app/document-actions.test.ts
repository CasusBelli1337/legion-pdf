import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloseChoice, DocumentSession, OpenedDocument, SaveResult } from '@shared/types';
import { AT_REST } from '@renderer/app/at-rest.testkit';

// The viewer barrel pulls in pdfjs and its worker asset; only its two
// bookkeeping exports matter here.
vi.mock('../components/viewer', () => ({
  finishPrint: vi.fn(),
  preparePrint: vi.fn(),
  forgetTabView: vi.fn(),
}));

const { closeDocument, decideOpen, openPaths, printActive } = await import('./document-actions');
const { useAppStore } = await import('./store');

const SAVE_RESULT: SaveResult = {
  filePath: 'C:\\Matters\\Deposition.pdf',
  byteLength: 2048,
  savedAt: '2026-08-10T18:00:00.000Z',
};

const file = {
  open: vi.fn(async (_path: string): Promise<OpenedDocument> => session()),
  close: vi.fn(async (): Promise<void> => undefined),
  save: vi.fn(async (): Promise<SaveResult> => SAVE_RESULT),
  saveAs: vi.fn(async (): Promise<SaveResult | null> => SAVE_RESULT),
};
const appBridge = {
  confirmClose: vi.fn(async (): Promise<CloseChoice> => 'cancel'),
  print: vi.fn(async (): Promise<void> => undefined),
};

// The gate before a document leaves has its own tests (features/leave); here the
// survey finds nothing, as for a document with no comments.
const leave = {
  survey: vi.fn(async () => ({ items: [], unsaved: false, ask: false })),
  allow: vi.fn(async (): Promise<void> => undefined),
};

vi.stubGlobal('window', { librarius: { file: { ...AT_REST, ...file }, app: appBridge, leave } });

function session(overrides: Partial<DocumentSession> = {}): DocumentSession {
  return {
    id: 'doc-1',
    filePath: 'C:\\Matters\\Deposition.pdf',
    fileName: 'Deposition.pdf',
    bytes: new Uint8Array([1, 2, 3]),
    pageCount: 4,
    dirty: true,
    ...overrides,
  };
}

function openIds(): string[] {
  return useAppStore.getState().sessions.map((item) => item.id);
}

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ sessions: [session()], activeId: 'doc-1', error: null, busy: null });
});

/**
 * F-4. Live QA closed a dirty tab and the watermark it had just applied was
 * gone — no dialog, no toast, no undo. All three answers are pinned here.
 */
describe('closing a tab with unsaved changes', () => {
  it('asks before dropping the work, naming the file', async () => {
    appBridge.confirmClose.mockResolvedValueOnce('discard');
    await closeDocument('doc-1');
    expect(appBridge.confirmClose).toHaveBeenCalledWith('Deposition.pdf');
  });

  it('keeps the tab and saves nothing when the attorney cancels', async () => {
    appBridge.confirmClose.mockResolvedValueOnce('cancel');
    await closeDocument('doc-1');
    expect(openIds()).toEqual(['doc-1']);
    expect(file.close).not.toHaveBeenCalled();
    expect(file.save).not.toHaveBeenCalled();
  });

  it('closes without saving when that is what the attorney chose', async () => {
    appBridge.confirmClose.mockResolvedValueOnce('discard');
    await closeDocument('doc-1');
    expect(openIds()).toEqual([]);
    expect(file.close).toHaveBeenCalledWith('doc-1');
    expect(file.save).not.toHaveBeenCalled();
  });

  it('saves over the document before closing it', async () => {
    appBridge.confirmClose.mockResolvedValueOnce('save');
    await closeDocument('doc-1');
    expect(file.save).toHaveBeenCalledWith('doc-1');
    expect(file.saveAs).not.toHaveBeenCalled();
    expect(openIds()).toEqual([]);
  });

  it('asks where to put a document that has never been saved', async () => {
    useAppStore.setState({ sessions: [session({ filePath: null, fileName: 'Combined.pdf' })] });
    appBridge.confirmClose.mockResolvedValueOnce('save');
    await closeDocument('doc-1');
    expect(file.saveAs).toHaveBeenCalledWith('doc-1');
    expect(openIds()).toEqual([]);
  });

  // Backing out of the location dialog must back out of the close too.
  it('keeps the tab open when the Save As dialog is cancelled', async () => {
    useAppStore.setState({ sessions: [session({ filePath: null, fileName: 'Combined.pdf' })] });
    appBridge.confirmClose.mockResolvedValueOnce('save');
    file.saveAs.mockResolvedValueOnce(null);
    await closeDocument('doc-1');
    expect(openIds()).toEqual(['doc-1']);
    expect(file.close).not.toHaveBeenCalled();
  });

  it('keeps the tab open and explains when the save itself fails', async () => {
    appBridge.confirmClose.mockResolvedValueOnce('save');
    file.save.mockRejectedValueOnce(new Error('The file is read-only.'));
    await closeDocument('doc-1');
    expect(openIds()).toEqual(['doc-1']);
    expect(useAppStore.getState().error).toBe('Could not save: The file is read-only.');
  });

  // A broken prompt is not permission to throw the work away.
  it('keeps the tab open when the prompt cannot be raised at all', async () => {
    appBridge.confirmClose.mockRejectedValueOnce(new Error('no window'));
    await closeDocument('doc-1');
    expect(openIds()).toEqual(['doc-1']);
    expect(file.close).not.toHaveBeenCalled();
  });
});

/**
 * F-5, the renderer half. The main process resolves a cancelled print, so the
 * footer must be left exactly as it was — a cancel is a non-event, and the red
 * line is reserved for a printer that really did not work.
 */
describe('printing', () => {
  it('says nothing at all when the print dialog is cancelled', async () => {
    await printActive();

    expect(appBridge.print).toHaveBeenCalledWith('doc-1');
    expect(useAppStore.getState().error).toBeNull();
    expect(useAppStore.getState().notice).toBeNull();
  });

  it('still explains a print that genuinely failed', async () => {
    appBridge.print.mockRejectedValueOnce(new Error('Invalid printer settings'));
    await printActive();

    expect(useAppStore.getState().error).toBe('Could not print: Invalid printer settings');
  });
});

describe('closing a saved tab', () => {
  it('closes straight away without a prompt', async () => {
    useAppStore.setState({ sessions: [session({ dirty: false })] });
    await closeDocument('doc-1');
    expect(appBridge.confirmClose).not.toHaveBeenCalled();
    expect(file.close).toHaveBeenCalledWith('doc-1');
    expect(openIds()).toEqual([]);
  });

  it('does nothing for a tab that is not open', async () => {
    await closeDocument('doc-missing');
    expect(file.close).not.toHaveBeenCalled();
    expect(openIds()).toEqual(['doc-1']);
  });
});

/**
 * The owner: "sometimes the name changes or the name displayed in the tab isn't
 * the actual name of the PDF." Opening the same file twice was one way to get
 * there: two tabs, one name, two independent copies of the bytes — and the
 * second one, showing the version still on disk, takes the foreground, so the
 * edits look lost and saving that tab writes them away for real.
 */
describe('deciding what to open', () => {
  const open = [
    { id: 'doc-1', filePath: 'C:\\Matters\\Deposition.pdf' },
    { id: 'doc-2', filePath: null },
  ];

  it('reads a file that is not open yet', () => {
    expect(decideOpen(['C:\\Matters\\Exhibit A.pdf'], open)).toEqual({
      toOpen: ['C:\\Matters\\Exhibit A.pdf'],
      focusId: null,
    });
  });

  it('brings the existing tab forward instead of opening the file twice', () => {
    expect(decideOpen(['C:\\Matters\\Deposition.pdf'], open)).toEqual({
      toOpen: [],
      focusId: 'doc-1',
    });
  });

  // Explorer, the recent list and a drop all spell the same file differently.
  it('matches the same Windows file however it was spelled', () => {
    expect(decideOpen(['c:/matters/DEPOSITION.PDF'], open).toOpen).toEqual([]);
  });

  it('never matches a document that has never been saved', () => {
    expect(decideOpen([''], open).focusId).toBeNull();
  });

  it('opens the new files and leaves the open one alone', () => {
    const paths = ['C:\\Matters\\Deposition.pdf', 'C:\\Matters\\Exhibit A.pdf'];

    expect(decideOpen(paths, open)).toEqual({
      toOpen: ['C:\\Matters\\Exhibit A.pdf'],
      focusId: 'doc-1',
    });
  });

  it('has nothing to do when nothing is open', () => {
    expect(decideOpen(['C:\\Matters\\Deposition.pdf'], [])).toEqual({
      toOpen: ['C:\\Matters\\Deposition.pdf'],
      focusId: null,
    });
  });
});

describe('opening a converted web page', () => {
  it('says what the conversion left out, against the new tab', async () => {
    const note = '3 linked items elsewhere on this computer were not loaded.';
    const converted = session({ id: 'doc-7', filePath: null, fileName: 'statement.pdf' });
    file.open.mockResolvedValueOnce({ ...converted, notes: [note] });

    expect(await openPaths(['/matters/ashford/statement.html'])).toBe(true);

    const state = useAppStore.getState();
    expect(state.notice).toBe(note);
    expect(state.noticeDocId).toBe('doc-7');
    expect(state.sessions.find((item) => item.id === 'doc-7')).not.toHaveProperty('notes');
  });

  it('says nothing extra when nothing was left out', async () => {
    useAppStore.setState({ notice: null, noticeDocId: null });
    file.open.mockResolvedValueOnce(session({ id: 'doc-8', filePath: null }));

    await openPaths(['/matters/ashford/letter.docx']);

    expect(useAppStore.getState().notice).toBeNull();
  });
});
