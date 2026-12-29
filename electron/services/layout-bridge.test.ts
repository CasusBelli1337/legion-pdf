import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { IPC } from '@shared/ipc';
import type { LayoutRequest, LayoutResponse, PageLayout } from '@shared/types';

type Listener = (event: unknown, response: LayoutResponse) => void;
const listeners = new Map<string, Listener>();

vi.mock('electron', () => ({
  ipcMain: {
    on: (channel: string, listener: Listener) => listeners.set(channel, listener),
  },
}));

const { MainLayoutBridge } = await import('./layout-bridge');
const { trustSender } = await import('../ipc/guard');

// The bridge listens through the guard: the answer must come from the app's own
// window and fit the channel's schema, or it is dropped.
trustSender(() => true);

const LAYOUT: PageLayout = {
  page: 1,
  size: { width: 612, height: 792 },
  rotation: 0,
  fonts: {},
  runs: [],
  images: [],
  rules: [],
  printedPageNumber: null,
};

function windowThatAnswers(answer: (request: LayoutRequest) => Partial<LayoutResponse>) {
  const send = vi.fn((_channel: string, request: LayoutRequest) => {
    const reply = listeners.get(IPC.layout.response);
    queueMicrotask(() =>
      reply?.(null, { requestId: request.requestId, layout: null, ...answer(request) })
    );
  });
  return { window: { webContents: { send } } as unknown as BrowserWindow, send };
}

beforeEach(() => listeners.clear());

describe('MainLayoutBridge', () => {
  it('sends a layout:request and resolves with the renderer’s answer', async () => {
    const { window, send } = windowThatAnswers(() => ({ layout: LAYOUT }));
    const bridge = new MainLayoutBridge(() => window);
    const response = await bridge.request({ docId: 'doc', page: 1 });
    expect(response.layout).toEqual(LAYOUT);
    expect(send).toHaveBeenCalledWith(
      IPC.layout.request,
      expect.objectContaining({ docId: 'doc', page: 1 })
    );
  });

  it('rejects with the renderer’s plain-English error', async () => {
    const { window } = windowThatAnswers(() => ({ error: 'Page 9 is outside this document.' }));
    const bridge = new MainLayoutBridge(() => window);
    await expect(bridge.request({ docId: 'doc', page: 9 })).rejects.toThrow(
      /outside this document/
    );
  });

  it('rejects a null layout with no error rather than resolving empty', async () => {
    const { window } = windowThatAnswers(() => ({}));
    const bridge = new MainLayoutBridge(() => window);
    await expect(bridge.request({ docId: 'doc', page: 1 })).rejects.toThrow(
      /layout of the page could not be read/
    );
  });

  // An answer that is not from the app's own window, or is not shaped like an
  // answer, is dropped at the guard: the request simply never hears it.
  it('ignores an answer from another page, and one with a field it does not know', async () => {
    trustSender(() => false);
    const stranger = windowThatAnswers(() => ({ layout: LAYOUT }));
    await expect(
      new MainLayoutBridge(() => stranger.window, 20).request({ docId: 'doc', page: 1 })
    ).rejects.toThrow(/took too long/);

    trustSender(() => true);
    const odd = windowThatAnswers(
      () => ({ layout: LAYOUT, extra: 'x' }) as Partial<LayoutResponse>
    );
    await expect(
      new MainLayoutBridge(() => odd.window, 20).request({ docId: 'doc', page: 1 })
    ).rejects.toThrow(/took too long/);
  });

  it('rejects when there is no window, and times out when the renderer never answers', async () => {
    const bridge = new MainLayoutBridge(() => null, 20);
    await expect(bridge.request({ docId: 'doc', page: 1 })).rejects.toThrow(/No window/);
    const silent = { webContents: { send: vi.fn() } } as unknown as BrowserWindow;
    const slow = new MainLayoutBridge(() => silent, 20);
    await expect(slow.request({ docId: 'doc', page: 2 })).rejects.toThrow(/took too long/);
  });
});

it('retries the same revision through the guarded channel until the tab catches up', async () => {
  vi.useFakeTimers();
  try {
    let behind = true;
    const { window, send } = windowThatAnswers(() =>
      behind ? { revisionMismatch: true, error: 'Updating' } : { layout: LAYOUT }
    );
    const bridge = new MainLayoutBridge(() => window);
    const request = { docId: 'doc', page: 1, revision: 0, pictures: false };
    const answer = bridge.request(request);
    await vi.advanceTimersByTimeAsync(0);
    behind = false;
    await vi.advanceTimersByTimeAsync(500);
    expect((await answer).layout).toEqual(LAYOUT);
    expect(send).toHaveBeenCalledTimes(2);
    const ids = send.mock.calls.map(([, sent]) => {
      expect(sent).toMatchObject(request);
      return sent.requestId;
    });
    expect(new Set(ids).size).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
