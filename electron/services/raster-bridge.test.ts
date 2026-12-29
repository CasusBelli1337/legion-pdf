/**
 * The line in front of the window: how many pages are sent at once, whose clock
 * runs, and that a page which never comes back fails rather than waits for ever.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RasterRequest, RasterResponse } from '@shared/types';

let respond: (response: RasterResponse) => void = () => undefined;
vi.mock('../ipc/guard', () => ({
  listen: (_channel: string, listener: typeof respond) => {
    respond = listener;
  },
}));

const { MainRasterBridge, maxDrawingFor } = await import('./raster-bridge');

const sent: RasterRequest[] = [];
const window = {
  webContents: { send: (_channel: string, request: RasterRequest) => sent.push(request) },
} as never;

function drawn(page: number, overrides: Partial<RasterResponse> = {}): void {
  const request = sent.find((item) => item.page === page);
  if (request === undefined) throw new Error(`page ${page} was never sent`);
  respond({
    requestId: request.requestId,
    png: new Uint8Array([1]),
    widthPx: 1,
    heightPx: 1,
    ...overrides,
  });
}

function bridge(maxDrawing: number) {
  return new MainRasterBridge(() => window, { timeoutMs: 1000, maxDrawing });
}

const page = (number: number) => ({ docId: 'doc-1', page: number, dpi: 300 });

beforeEach(() => {
  vi.useFakeTimers();
  sent.length = 0;
});
afterEach(() => vi.useRealTimers());

describe('MainRasterBridge', () => {
  it('sends a few pages at a time and the next as one comes back', async () => {
    const raster = bridge(2);
    const first = raster.request(page(1));
    void raster.request(page(2));
    void raster.request(page(3));
    expect(sent.map((item) => item.page)).toEqual([1, 2]);

    drawn(1);
    await expect(first).resolves.toMatchObject({ widthPx: 1 });
    expect(sent.map((item) => item.page)).toEqual([1, 2, 3]);
  });

  // The old clock started on asking, so page 3 here failed the whole run.
  it('does not count the wait behind slow pages', async () => {
    const raster = bridge(2);
    const pages = [1, 2, 3, 4].map((number) => raster.request(page(number)));
    for (const number of [1, 2, 3, 4]) {
      await vi.advanceTimersByTimeAsync(900);
      drawn(number);
    }
    await expect(Promise.all(pages)).resolves.toHaveLength(4);
  });

  it('fails a page that hangs, by name, and lets the rest go on', async () => {
    const raster = bridge(2);
    const hung = expect(raster.request(page(1))).rejects.toThrow('Page 1 took too long to draw');
    const second = raster.request(page(2));
    await vi.advanceTimersByTimeAsync(500);
    drawn(2);
    await expect(second).resolves.toBeDefined();
    await vi.advanceTimersByTimeAsync(500);
    await hung;
  });

  it('fails every page of a window that stopped answering, waiting ones too', async () => {
    const raster = bridge(2);
    const pages = [1, 2, 3].map((number) => raster.request(page(number)));
    const settled = Promise.allSettled(pages);
    await vi.advanceTimersByTimeAsync(3000);
    expect((await settled).map((item) => item.status)).toEqual([
      'rejected',
      'rejected',
      'rejected',
    ]);
  });

  it('rejects an empty picture, a reported error, and a missing window', async () => {
    const raster = bridge(2);
    const empty = raster.request(page(1));
    const failed = raster.request(page(2));
    drawn(1, { png: new Uint8Array(0) });
    drawn(2, { png: null, error: 'Bad page.' });
    await expect(empty).rejects.toThrow(/empty picture/);
    await expect(failed).rejects.toThrow('Bad page.');
    await expect(new MainRasterBridge(() => null).request(page(1))).rejects.toThrow(/No window/);
  });

  it('asks a small laptop for fewer pages at once than a large machine', () => {
    expect([1, 2, 4, 8, 128].map(maxDrawingFor)).toEqual([1, 1, 2, 4, 4]);
  });
});

it('a throwing send frees its slot and starts the next waiting picture immediately', async () => {
  const broken = {
    webContents: {
      send: () => {
        throw new Error('Window closed.');
      },
    },
  };
  let next = 0;
  const raster = new MainRasterBridge(() => (++next === 2 ? (broken as never) : window), {
    maxDrawing: 1,
  });
  const first = raster.request(page(1));
  const second = expect(raster.request(page(2))).rejects.toThrow('Window closed.');
  const last = raster.request(page(3));
  drawn(1);
  await second;
  expect(sent.map((job) => job.page)).toEqual([1, 3]);
  drawn(3);
  await Promise.all([first, last]);
  expect(vi.getTimerCount()).toBe(0);
});

it('refuses a picture for a redaction that does not say how it was drawn', async () => {
  const raster = bridge(2);
  const frame = {
    ref: { num: 7, gen: 1 },
    view: [1, 2, 3, 4],
    rotate: 90,
    userUnit: 2,
    viewport: { width: 4, height: 4 },
  };
  const told = raster.request({ ...page(1), redaction: 'source' });
  const silent = raster.request({ ...page(2), redaction: 'source' });
  drawn(1, { frame });
  drawn(2);
  await expect(told).resolves.toMatchObject({ frame });
  await expect(silent).rejects.toThrow(/page 2/);
});

it('releases a stale picture’s slot and stops retrying a window that stays behind', async () => {
  const raster = bridge(1);
  const request = { ...page(1), revision: 3 };
  const stopped = expect(raster.request(request)).rejects.toThrow(/still updating/);
  const second = raster.request(page(2));
  const refuse = (sent: RasterRequest) =>
    respond({
      requestId: sent.requestId,
      png: null,
      widthPx: 0,
      heightPx: 0,
      revisionMismatch: true,
    });
  refuse(sent[0]!);
  drawn(2);
  await second;
  for (let index = 2; index < 50; index++) {
    await vi.advanceTimersByTimeAsync(100);
    const next = sent[index];
    if (!next) break;
    expect(next).toMatchObject(request);
    refuse(next);
  }
  await stopped;
  expect(sent.length).toBeGreaterThan(2);
  expect(vi.getTimerCount()).toBe(0);
});
