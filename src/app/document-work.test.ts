import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession } from '@shared/types';

/**
 * A long highlight is one request per page. The file below stands in for the
 * main process: it holds whatever pages have been highlighted so far, and a
 * save writes exactly that.
 */

// The viewer barrel pulls in pdfjs and its worker asset; only its bookkeeping matters here.
vi.mock('../components/viewer', () => ({
  finishPrint: vi.fn(),
  preparePrint: vi.fn(),
  forgetTabView: vi.fn(),
}));

const DOC: DocumentSession = {
  id: 'doc-1',
  filePath: '/matters/Ashford.pdf',
  fileName: 'Ashford.pdf',
  bytes: new Uint8Array([1]),
  pageCount: 8,
  dirty: false,
};

let highlighted: number[] = [];
let onDisk: number[] | null = null;
let mainIsDoing: string | null = null;
let mainFinishes = (): void => undefined;
const busyLines: (string | null)[] = [];
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const file = {
  underway: () => Promise.resolve(mainIsDoing),
  settled: () => new Promise<void>((resolve) => (mainFinishes = resolve)),
  undoState: () => Promise.resolve({ canUndo: false, canRedo: false }),
  signatures: () => Promise.resolve({ removed: null }),
  read: () =>
    Promise.resolve({ ...DOC, dirty: onDisk === null || onDisk.length < highlighted.length }),
  save: vi.fn(async () => {
    onDisk = [...highlighted];
  }),
  saveAs: vi.fn(async () => {
    onDisk = [...highlighted];
    return { filePath: '/matters/Copy.pdf' };
  }),
  close: vi.fn(async () => undefined),
};
const confirmClose = vi.fn(async () => 'cancel');
vi.stubGlobal('window', { librarius: { file, app: { confirmClose } } });

const { useAppStore } = await import('./store');
const { saveActive, saveActiveAs, closeDocument } = await import('./document-actions');
const { rendererInventory } = await import('./exit-actions');
const { isBeingChanged, whileChanging } = await import('./document-work');
const { runDocumentOp } = await import('@renderer/features/stamps/use-stamp-runner');

const PAGES = [1, 2, 3, 4, 5, 6, 7, 8];

function highlightEightPages() {
  return runDocumentOp('doc-1', 'Highlighting the selection', async () => {
    for (const page of PAGES) {
      await tick();
      highlighted.push(page);
    }
    return 'Highlighted 8 pages.';
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  highlighted = [];
  onDisk = null;
  mainIsDoing = null;
  busyLines.length = 0;
  useAppStore.setState({ sessions: [DOC], activeId: 'doc-1', busy: null, error: null });
});

useAppStore.subscribe((state) => busyLines.push(state.busy));

describe('saving while a long highlight is still being applied', () => {
  it.each([
    ['Save', saveActive],
    ['Save As', saveActiveAs],
  ])('%s writes the whole highlight, and says what it is waiting for', async (_name, save) => {
    const highlight = highlightEightPages();
    await tick();
    await save();
    await highlight;

    expect(onDisk).toEqual(PAGES);
    expect(busyLines).toContain('Highlighting the selection – saving as soon as it is done');
    expect(useAppStore.getState().busy).toBeNull();
    expect(useAppStore.getState().sessions[0]?.dirty).toBe(false);
  });

  it('takes a second click on Save as the same save', async () => {
    const highlight = highlightEightPages();
    await Promise.all([saveActiveAs(), saveActiveAs(), saveActive()]);
    await highlight;
    expect(file.saveAs).toHaveBeenCalledTimes(1);
    expect(file.save).not.toHaveBeenCalled();
  });
});

describe('closing while a change is still being applied', () => {
  it('waits, then asks about the change that has just landed', async () => {
    const highlight = highlightEightPages();
    await closeDocument('doc-1');
    await highlight;

    expect(highlighted).toEqual(PAGES);
    expect(confirmClose).toHaveBeenCalledTimes(1);
    expect(file.close).not.toHaveBeenCalled();
  });

  it('counts as unsaved work when the attorney quits', async () => {
    const highlight = highlightEightPages();
    expect(rendererInventory()[0]?.edits).toBe(true);
    await highlight;
    expect(isBeingChanged('doc-1')).toBe(false);
  });
});

describe('a change the main process is making', () => {
  it('is waited for too, and named', async () => {
    mainIsDoing = 'Centurion’s change';
    const saving = saveActive();
    await vi.waitFor(() =>
      expect(useAppStore.getState().busy).toBe(
        'Finishing Centurion’s change – saving as soon as it is done'
      )
    );
    expect(file.save).not.toHaveBeenCalled();
    highlighted = [1];
    mainIsDoing = null;
    mainFinishes();
    await saving;
    expect(onDisk).toEqual([1]);
  });
});

describe('two changes to one document', () => {
  it('run one after the other, and the second runs even when the first fails', async () => {
    const log: string[] = [];
    const first = whileChanging('doc-1', 'Stamping', async () => {
      await tick();
      log.push('first');
      throw new Error('no');
    });
    const second = whileChanging('doc-1', 'Numbering', async () => void log.push('second'));
    await expect(first).rejects.toThrow('no');
    await second;
    expect(log).toEqual(['first', 'second']);
  });
});
