/**
 * Leaving the app with redaction marks pending, through the real save gates.
 *
 * Marks live only here, in the renderer. Before this, quitting with a clean
 * marked document closed without a word, and "Save and quit" – or the updater's
 * "Save all and restart" – could write a marked document without the redaction
 * question File > Save asks. Main's half of the quit is pinned in
 * electron/services/close-guard-quit.test.ts; this file pins what the renderer
 * does when main asks, and the restart path, which runs from here.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExitRequest, ExitResponse } from '@shared/exit-work';
import type {
  CloseChoice,
  DocumentSession,
  OpResult,
  ProgressEvent,
  RedactVerifyResult,
  RedactionBox,
  SaveResult,
  UpdateInstallOutcome,
} from '@shared/types';
import type { Departure } from '../features/redact/exit-messages';
import type { RedactionGateChoice } from '../features/redact/redact-consent';
import { AT_REST } from '@renderer/app/at-rest.testkit';

vi.mock('../components/viewer', () => ({
  finishPrint: vi.fn(),
  preparePrint: vi.fn(),
  forgetTabView: vi.fn(),
}));

// Image-only rebuilt pages: the renderer's last proof finds nothing readable.
vi.mock('../features/redact/page-text-boxes', () => ({
  readPageTextBoxes: vi.fn(async (_bytes: Uint8Array, pages: readonly number[]) =>
    pages.map((page) => ({ page, boxes: [] }))
  ),
}));

/** Every question and every write, in the order they happened. */
const events: string[] = [];

const askAtSave = vi.fn(
  async (
    _count: number,
    _pages: number,
    _leaving: Departure | null
  ): Promise<RedactionGateChoice> => 'cancel'
);
vi.mock('../features/redact/redact-confirm-host', () => ({
  askToDestroy: vi.fn(),
  askAtSave: (count: number, pages: number, leaving: Departure | null) => {
    events.push('redaction question');
    return askAtSave(count, pages, leaving);
  },
  reportRedactProgress: vi.fn(),
  closeRedactConfirm: vi.fn(),
}));

const { registerExitResponder, saveAllForExit } = await import('./exit-actions');
const { saveAllThenRestart } = await import('../features/update/update-actions');
const { closeDocument, saveActive } = await import('./document-actions');
const { useAppStore } = await import('./store');
const { useRedactionStore } = await import('../features/redact/redaction-store');

const SOURCE_ID = 'doc-1';
const OTHER_ID = 'doc-2';
const REDACTED_ID = 'doc-redacted';

function session(overrides: Partial<DocumentSession> = {}): DocumentSession {
  return {
    id: SOURCE_ID,
    filePath: 'C:\\Matters\\Deposition.pdf',
    fileName: 'Deposition.pdf',
    bytes: new Uint8Array([1, 2, 3]),
    pageCount: 4,
    dirty: false,
    revision: 0,
    ...overrides,
  };
}

const OTHER = session({ id: OTHER_ID, fileName: 'Brief.pdf', filePath: 'C:\\Matters\\Brief.pdf' });

const SAVED: SaveResult = {
  filePath: 'C:\\Matters\\Deposition (redacted).pdf',
  byteLength: 4096,
  savedAt: '2026-12-14T18:00:00.000Z',
};

const file = {
  read: vi.fn(async (docId: string): Promise<DocumentSession> => {
    if (docId === REDACTED_ID) return session({ id: REDACTED_ID, filePath: null });
    return docId === OTHER_ID ? OTHER : session();
  }),
  save: vi.fn(async (docId: string): Promise<SaveResult> => {
    events.push(`save ${docId}`);
    return SAVED;
  }),
  saveAs: vi.fn(async (docId: string, _name?: string): Promise<SaveResult | null> => {
    events.push(`save as ${docId}`);
    return SAVED;
  }),
};

const redact = {
  apply: vi.fn(async (): Promise<OpResult<RedactVerifyResult>> => ({
    bytes: new Uint8Array([9, 9, 9]),
    pagesIn: 4,
    pagesOut: 4,
    detail: {
      verified: true,
      pagesRebuilt: [3],
      instancesDestroyed: 1,
      survivingStrings: [],
      terms: [],
      docId: REDACTED_ID,
    },
  })),
};

let onExitRequest: (request: ExitRequest) => void = () => undefined;
const answers: ExitResponse[] = [];
const app = {
  onExitRequest: (callback: (request: ExitRequest) => void) => {
    onExitRequest = callback;
    return () => undefined;
  },
  answerExit: (response: ExitResponse) => answers.push(response),
  closeWindow: vi.fn(),
  confirmClose: vi.fn(async (): Promise<CloseChoice> => 'cancel'),
};
const pageClose = vi.fn();
const update = {
  install: vi.fn(async (): Promise<UpdateInstallOutcome> => ({ outcome: 'restarting' })),
};
const onProgress = vi.fn((_channel: string, _cb: (event: ProgressEvent) => void) => () => {});

vi.stubGlobal('window', {
  librarius: { file: { ...AT_REST, ...file }, redact, app, update, onProgress },
  close: pageClose,
});

function markSource(count: number): void {
  const marks: RedactionBox[] = Array.from({ length: count }, (_, index) => ({
    id: `mark-${index}`,
    page: 3,
    rect: { x: 10, y: 20 + index * 15, width: 90, height: 12 },
  }));
  useRedactionStore.setState({ docId: SOURCE_ID, marks, selectedId: null, drawing: false });
}

/** Main's question, answered the way the real renderer answers it. */
async function mainAsks(step: ExitRequest['step']): Promise<ExitResponse> {
  const requestId = `request-${answers.length}`;
  onExitRequest({ requestId, step });
  await vi.waitFor(() =>
    expect(answers.find((item) => item.requestId === requestId)).toBeDefined()
  );
  const reply = answers.find((item) => item.requestId === requestId);
  if (reply === undefined) throw new Error('no answer');
  return reply;
}

beforeEach(() => {
  vi.clearAllMocks();
  events.length = 0;
  answers.length = 0;
  askAtSave.mockResolvedValue('cancel');
  useRedactionStore.getState().resetRun();
  markSource(0);
  useAppStore.setState({
    sessions: [session(), OTHER],
    activeId: OTHER_ID,
    error: null,
    busy: null,
    notice: null,
  });
  registerExitResponder();
});

describe('what main is told before a quit', () => {
  it('reports every open tab, with the marks main cannot see', async () => {
    markSource(3);
    expect(await mainAsks({ kind: 'inventory' })).toMatchObject({
      kind: 'inventory',
      documents: [
        { docId: SOURCE_ID, edits: false, pendingMarks: 3 },
        { docId: OTHER_ID, edits: false, pendingMarks: 0 },
      ],
    });
  });
});

describe('saving a marked document because main is quitting', () => {
  it('asks the redaction question before anything is written', async () => {
    markSource(2);
    askAtSave.mockResolvedValueOnce('save-anyway');
    expect(await mainAsks({ kind: 'save', docId: SOURCE_ID })).toMatchObject({ saved: true });
    expect(events).toEqual(['redaction question', `save ${SOURCE_ID}`]);
  });

  it('brings the document forward so the question is about the page on screen', async () => {
    markSource(1);
    await mainAsks({ kind: 'save', docId: SOURCE_ID });
    expect(useAppStore.getState().activeId).toBe(SOURCE_ID);
  });

  it('asks as a quit, because the marks do not survive it', async () => {
    markSource(2);
    await mainAsks({ kind: 'save', docId: SOURCE_ID });
    expect(askAtSave).toHaveBeenCalledWith(2, 1, 'quit');
  });

  it('writes nothing and stops the quit when the question is cancelled', async () => {
    markSource(2);
    expect(await mainAsks({ kind: 'save', docId: SOURCE_ID })).toMatchObject({ saved: false });
    expect(events).toEqual(['redaction question']);
  });

  it('saves the redacted copy, never the source, when the marks are applied', async () => {
    markSource(2);
    askAtSave.mockResolvedValueOnce('apply');
    expect(await mainAsks({ kind: 'save', docId: SOURCE_ID })).toMatchObject({ saved: false });
    expect(file.saveAs).toHaveBeenCalledWith(REDACTED_ID, 'Deposition (redacted).pdf');
    expect(events).not.toContain(`save ${SOURCE_ID}`);
  });
});

describe('Save all and restart with marks pending', () => {
  it('asks about the marked document first, then saves the rest and restarts', async () => {
    markSource(2);
    useAppStore.setState({ sessions: [{ ...OTHER, dirty: true }, session()] });
    askAtSave.mockResolvedValueOnce('save-anyway');
    expect(await saveAllThenRestart()).toEqual({ kind: 'restarting' });
    expect(events).toEqual(['redaction question', `save ${SOURCE_ID}`, `save ${OTHER_ID}`]);
    expect(update.install).toHaveBeenCalledTimes(1);
  });

  // 0.10.0 smoke test: the question said the marks "stay where they are, ready to
  // apply later", and the restart then emptied the window's memory of them.
  it('asks as a restart, because the marks do not survive it', async () => {
    markSource(2);
    await saveAllThenRestart();
    expect(askAtSave).toHaveBeenCalledWith(2, 1, 'restart');
  });

  it('does not restart, and saves nothing, when the question is cancelled', async () => {
    markSource(2);
    useAppStore.setState({ sessions: [{ ...OTHER, dirty: true }, session()] });
    expect(await saveAllThenRestart()).toEqual({
      kind: 'unsaved',
      fileNames: ['Brief.pdf', 'Deposition.pdf'],
    });
    expect(events).toEqual(['redaction question']);
    expect(update.install).not.toHaveBeenCalled();
  });

  it('saves the redacted copy, leaves the source unwritten, and does not restart', async () => {
    markSource(2);
    useAppStore.setState({ sessions: [{ ...OTHER, dirty: true }, session()] });
    askAtSave.mockResolvedValueOnce('apply');
    expect(await saveAllThenRestart()).toEqual({ kind: 'unsaved', fileNames: ['Brief.pdf'] });
    expect(file.saveAs).toHaveBeenCalledWith(REDACTED_ID, 'Deposition (redacted).pdf');
    expect(events).toEqual(['redaction question', `save as ${REDACTED_ID}`]);
    expect(update.install).not.toHaveBeenCalled();
  });

  it('has nothing to ask when only clean tabs are open', async () => {
    expect(await saveAllForExit()).toBe(true);
    expect(events).toEqual([]);
  });
});

describe('the other saves', () => {
  it('asks as a close when a marked tab is closed through its save', async () => {
    markSource(2);
    app.confirmClose.mockResolvedValueOnce('save');
    await closeDocument(SOURCE_ID);
    expect(askAtSave).toHaveBeenCalledWith(2, 1, 'close');
    expect(useAppStore.getState().sessions).toHaveLength(2);
  });

  it('keeps the plain question for File > Save, where the marks do stay', async () => {
    markSource(2);
    useAppStore.setState({ activeId: SOURCE_ID });
    await saveActive();
    expect(askAtSave).toHaveBeenCalledWith(2, 1, null);
  });
});

// R3 (red team): window.close() from the page closed the app with two marks
// pending and no question; it never raised the window's 'close' event.
describe('a close the page starts itself', () => {
  it('goes to main, which closes the window the way the X does', () => {
    markSource(2);
    window.close();
    expect(app.closeWindow).toHaveBeenCalledTimes(1);
    expect(pageClose).not.toHaveBeenCalled();
  });

  it('puts the page close back when the responder is taken down', () => {
    const before = window.close;
    const stop = registerExitResponder();
    expect(window.close).not.toBe(before);
    stop();
    expect(window.close).toBe(before);
  });
});
