import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession, OpenFileOptions, OpenedDocument, UndoState } from '@shared/types';

// The viewer barrel pulls in pdfjs and its worker asset; only its bookkeeping matters here.
vi.mock('@renderer/components/viewer', () => ({
  finishPrint: vi.fn(),
  preparePrint: vi.fn(),
  forgetTabView: vi.fn(),
}));

const { openPaths } = await import('@renderer/app/document-actions');
const { useAppStore } = await import('@renderer/app/store');
const { convertAgainWithLocalFiles } = await import('./convert-again');
const { useConversionStore } = await import('./conversion-store');

const PAGE = '/home/ashford/Downloads/statement.html';
const UNTOUCHED: UndoState = { canUndo: false, canRedo: false };

function session(id: string): DocumentSession {
  return {
    id,
    filePath: null,
    fileName: 'statement.pdf',
    bytes: new Uint8Array([1, 2, 3]),
    pageCount: 1,
    dirty: true,
  };
}

const FIRST: OpenedDocument = {
  ...session('doc-first'),
  notes: ['2 files beside the page were asked for and not loaded: hard.png, scan.png.'],
  localFiles: { used: ['statement_files/logo.png'], offered: ['hard.png', 'scan.png'] },
};
const SECOND: OpenedDocument = {
  ...session('doc-second'),
  notes: ['3 local files were loaded into this PDF: hard.png, scan.png, statement_files/logo.png.'],
  localFiles: { used: ['hard.png', 'scan.png', 'statement_files/logo.png'], offered: [] },
};

const file = {
  open: vi.fn(async (_path: string, options?: OpenFileOptions): Promise<OpenedDocument> =>
    options === undefined ? FIRST : SECOND
  ),
  close: vi.fn(async (): Promise<void> => undefined),
  undoState: vi.fn(async (): Promise<UndoState> => UNTOUCHED),
};

vi.stubGlobal('window', { librarius: { file } });

function openIds(): string[] {
  return useAppStore.getState().sessions.map((item) => item.id);
}

beforeEach(async () => {
  vi.clearAllMocks();
  useAppStore.setState({ sessions: [], activeId: null, error: null, busy: null, notice: null });
  useConversionStore.setState({ byDoc: {} });
  await openPaths([PAGE]);
});

describe('opening a web page that asks for files beside it', () => {
  it('asks main for nothing extra, and keeps the names for the notice', () => {
    expect(file.open).toHaveBeenCalledExactlyOnceWith(PAGE);
    expect(useConversionStore.getState().byDoc['doc-first']).toEqual({
      sourcePath: PAGE,
      sourceName: 'statement.html',
      localFiles: FIRST.localFiles,
    });
    expect(useAppStore.getState().notice).toBe(FIRST.notes?.join(' '));
    expect(useAppStore.getState().sessions[0]).not.toHaveProperty('localFiles');
  });

  it('keeps no record for a file that asked for no local files', async () => {
    file.open.mockResolvedValueOnce(session('doc-plain'));
    await openPaths(['/home/ashford/letter.docx']);

    expect(useConversionStore.getState().byDoc['doc-plain']).toBeUndefined();
  });
});

describe('Convert again with the files the attorney ticked', () => {
  it('sends exactly the names the first conversion reported, and replaces the untouched tab', async () => {
    await convertAgainWithLocalFiles('doc-first');

    expect(file.open).toHaveBeenLastCalledWith(PAGE, {
      includeLocalFiles: ['hard.png', 'scan.png'],
    });
    expect(file.close).toHaveBeenCalledExactlyOnceWith('doc-first');
    expect(openIds()).toEqual(['doc-second']);
    expect(useAppStore.getState().notice).toBe(SECOND.notes?.join(' '));
    expect(useAppStore.getState().busy).toBeNull();
    // The new tab's receipt lists what is now in the PDF; the old record is gone on the next open.
    expect(useConversionStore.getState().byDoc['doc-second']?.localFiles).toEqual(
      SECOND.localFiles
    );
  });

  it('leaves a tab the attorney changed open, and says so', async () => {
    file.undoState.mockResolvedValueOnce({ canUndo: true, canRedo: false, undoMark: 4 });

    await convertAgainWithLocalFiles('doc-first');

    expect(file.close).not.toHaveBeenCalled();
    expect(openIds()).toEqual(['doc-first', 'doc-second']);
    expect(useAppStore.getState().activeId).toBe('doc-second');
    expect(useAppStore.getState().notice).toContain('The first conversion is still open');
  });

  it('keeps the first conversion and reports the failure when the second one fails', async () => {
    file.open.mockRejectedValueOnce(new Error('The page could not be laid out.'));

    await convertAgainWithLocalFiles('doc-first');

    expect(openIds()).toEqual(['doc-first']);
    expect(useAppStore.getState().error).toContain('Could not convert that page again');
    expect(useAppStore.getState().busy).toBeNull();
  });

  it('does nothing for a document with nothing left to include', async () => {
    await convertAgainWithLocalFiles('doc-first');
    file.open.mockClear();

    await convertAgainWithLocalFiles('doc-second');
    await convertAgainWithLocalFiles('doc-never-converted');

    expect(file.open).not.toHaveBeenCalled();
  });
});
