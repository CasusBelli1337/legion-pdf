import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { IPC } from '@shared/ipc';
import type { ExitRequest, ExitResponse } from '@shared/exit-work';

/**
 * The round-trip a quit makes to the renderer. What matters: an answer reaches
 * the question that asked it, a window that cannot answer never blocks the quit
 * forever, and a save that could not happen is loud rather than "saved".
 */

type ResponseListener = (event: unknown, response: ExitResponse) => void;
let respond: ResponseListener = () => undefined;

vi.mock('electron', () => ({
  ipcMain: {
    on: (_channel: string, listener: ResponseListener) => {
      respond = listener;
    },
  },
}));

const { MainExitBridge } = await import('./exit-bridge');
const { trustSender } = await import('../ipc/guard');

// The bridge listens through the guard: the answer must come from the app's own
// window and fit the channel's schema, or it is dropped.
trustSender(() => true);

/** A renderer that answers each request the way the test says, or never. */
class FakeContents extends EventEmitter {
  sent: ExitRequest[] = [];
  loading = false;
  constructor(private readonly reply: ((request: ExitRequest) => ExitResponse | null) | null) {
    super();
  }
  isDestroyed(): boolean {
    return false;
  }
  isCrashed(): boolean {
    return false;
  }
  isLoadingMainFrame(): boolean {
    return this.loading;
  }
  send(channel: string, request: ExitRequest): void {
    expect(channel).toBe(IPC.app.exitRequest);
    this.sent.push(request);
    const response = this.reply?.(request) ?? null;
    if (response !== null) queueMicrotask(() => respond({}, response));
  }
}

function bridgeFor(contents: FakeContents | null, timeoutMs = 50) {
  const window = contents === null ? null : ({ webContents: contents } as unknown as BrowserWindow);
  return new MainExitBridge(() => window, timeoutMs);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('asking the renderer what it holds', () => {
  it('returns every tab the renderer reports', async () => {
    const documents = [{ docId: 'doc-1', edits: false, pendingMarks: 3 }];
    const contents = new FakeContents(({ requestId }) => ({
      requestId,
      kind: 'inventory',
      documents,
    }));
    expect(await bridgeFor(contents).inventory()).toEqual(documents);
  });

  it('gives up after the deadline when the renderer is hung', async () => {
    const contents = new FakeContents(null);
    expect(await bridgeFor(contents, 20).inventory()).toBeNull();
  });

  it('does not ask when there is no window, or the page is still loading', async () => {
    expect(await bridgeFor(null).inventory()).toBeNull();
    const loading = new FakeContents(null);
    loading.loading = true;
    expect(await bridgeFor(loading).inventory()).toBeNull();
    expect(loading.sent).toEqual([]);
  });

  it('stops waiting the moment the renderer goes away', async () => {
    vi.useFakeTimers();
    const contents = new FakeContents(null);
    const asked = bridgeFor(contents, 60_000).inventory();
    contents.emit('render-process-gone');
    expect(await asked).toBeNull();
  });
});

describe('saving through the renderer', () => {
  it('passes on what the renderer Save answered', async () => {
    const contents = new FakeContents(({ requestId, step }) => ({
      requestId,
      kind: 'save',
      saved: step.kind === 'save' && step.docId === 'doc-1',
    }));
    const bridge = bridgeFor(contents);
    expect(await bridge.save('doc-1')).toBe(true);
    expect(await bridge.save('doc-2')).toBe(false);
  });

  // A dialog can stay up as long as the attorney reads it: no deadline here.
  it('waits for the answer however long it takes', async () => {
    vi.useFakeTimers();
    const contents = new FakeContents(null);
    const saving = bridgeFor(contents, 20).save('doc-1');
    await vi.advanceTimersByTimeAsync(600_000);
    const [request] = contents.sent;
    respond({}, { requestId: request?.requestId ?? '', kind: 'save', saved: true });
    expect(await saving).toBe(true);
  });

  it('fails loudly when the renderer failed or went away', async () => {
    const failing = new FakeContents(({ requestId }) => ({
      requestId,
      kind: 'failed',
      message: 'Could not save: disk full',
    }));
    await expect(bridgeFor(failing).save('doc-1')).rejects.toThrow('disk full');

    const vanishing = new FakeContents(null);
    const saving = bridgeFor(vanishing).save('doc-1');
    vanishing.emit('destroyed');
    await expect(saving).rejects.toThrow('The window closed before the document was saved.');
  });
});
