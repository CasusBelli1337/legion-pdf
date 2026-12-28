import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RendererWork } from '@shared/exit-work';
import type { DocStore } from './services/doc-store';

/**
 * The wiring around the quit decision (the decision itself is pinned in
 * services/close-guard*.test.ts): the quit waits for the answer, a second X
 * click while a question is up does not ask twice, and the updater's own quit
 * is not asked about again after the attorney has already settled everything.
 */

type Listener = (...args: unknown[]) => void;
const appListeners = new Map<string, Listener>();
const updaterListeners = new Map<string, Listener>();
const quit = vi.fn();

vi.mock('electron', () => ({
  app: { on: (name: string, listener: Listener) => appListeners.set(name, listener), quit },
  autoUpdater: {
    on: (name: string, listener: Listener) => updaterListeners.set(name, listener),
  },
}));

const askConfirm = vi.fn(async (): Promise<number> => 1);
const showSaveFailure = vi.fn();
vi.mock('./services/native-dialogs', () => ({
  askConfirm: () => askConfirm(),
  saveAsWithDialog: vi.fn(),
  showSaveFailure: (message: string) => showSaveFailure(message),
}));

const inventory = vi.fn(async (): Promise<RendererWork[] | null> => [
  { docId: 'doc-1', edits: false, pendingMarks: 3 },
]);
const rendererSave = vi.fn(async (): Promise<boolean> => true);
vi.mock('./services/exit-bridge', () => ({
  MainExitBridge: class {
    inventory = inventory;
    save = rendererSave;
  },
}));

const { installUnsavedGuard } = await import('./unsaved-guard');

const store = {
  list: () => [{ id: 'doc-1', fileName: 'Deposition.pdf', filePath: 'C:\\D.pdf', dirty: false }],
  save: vi.fn(),
} as unknown as DocStore;

function quitEvent(): { preventDefault: ReturnType<typeof vi.fn> } {
  return { preventDefault: vi.fn() };
}

function fire(name: string, event: unknown): void {
  const listener = appListeners.get(name);
  if (listener === undefined) throw new Error(`${name} was never guarded`);
  listener(event);
}

beforeEach(() => {
  vi.clearAllMocks();
  appListeners.clear();
  updaterListeners.clear();
  installUnsavedGuard(store, () => null);
});

describe('the quit guard', () => {
  it('holds the quit, asks about the marks, and quits once the attorney answers', async () => {
    const event = quitEvent();
    fire('before-quit', event);
    expect(event.preventDefault).toHaveBeenCalled();
    await vi.waitFor(() => expect(quit).toHaveBeenCalledTimes(1));
    expect(askConfirm).toHaveBeenCalledTimes(1);
  });

  it('asks once, however many times quit is pressed while the question is up', async () => {
    fire('before-quit', quitEvent());
    const second = quitEvent();
    fire('before-quit', second);
    expect(second.preventDefault).toHaveBeenCalled();
    await vi.waitFor(() => expect(quit).toHaveBeenCalledTimes(1));
    expect(inventory).toHaveBeenCalledTimes(1);
  });

  it('stays open, and says so, when the renderer could not save', async () => {
    askConfirm.mockResolvedValueOnce(0);
    rendererSave.mockRejectedValueOnce(
      new Error('The window closed before the document was saved.')
    );
    fire('before-quit', quitEvent());
    await vi.waitFor(() => expect(showSaveFailure).toHaveBeenCalled());
    expect(quit).not.toHaveBeenCalled();
  });

  // The renderer saved (or refused) everything before it asked the updater to
  // install, so its quit must not raise the same questions a second time.
  it('lets the update installer quit without asking again', () => {
    updaterListeners.get('before-quit-for-update')?.();
    const event = quitEvent();
    fire('before-quit', event);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(inventory).not.toHaveBeenCalled();
  });
});
