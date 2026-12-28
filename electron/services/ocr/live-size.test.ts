import { describe, expect, it, vi } from 'vitest';
import { keepSized } from './live-size';
import type { LiveSizeOptions } from './live-size';
import { PoolSize } from './pool';

const MB = 1024 * 1024;

/** Plays the free-memory readings in turn, then ends the run. */
function playing(freeMb: number[], size: PoolSize, overrides: Partial<LiveSizeOptions> = {}) {
  const ended = new AbortController();
  const limits: number[] = [];
  const queue = [...freeMb];
  const onShort = vi.fn();
  const done = keepSized(
    {
      size,
      measureMachine: async () => {
        const next = queue.shift();
        if (next === undefined) ended.abort();
        if (Number.isNaN(next)) throw new Error('no counters');
        return { cores: 8, freeMemBytes: (next ?? 0) * MB, idleFraction: 1 };
      },
      pagesLeft: () => 300,
      onChange: () => {
        limits.push(size.limit);
        size.inFlight = size.limit;
      },
      onShort,
      everyMs: 1,
      ...overrides,
    },
    ended.signal
  );
  return { done, limits, onShort };
}

function sizeOf(limit: number): PoolSize {
  const size = new PoolSize(limit);
  size.inFlight = limit;
  return size;
}

describe('keepSized', () => {
  it('grows a run that started when memory was short, and shrinks it when memory goes', async () => {
    const { done, limits } = playing([1400, 1400, 1000, 1000, 720, 710, 500, 300], sizeOf(1));
    await done;
    expect(limits).toEqual([2, 3, 4, 3]);
  });

  it('does not grow on a single reading: memory dips free between two pages', async () => {
    const { done, limits } = playing([1400, 500, 1400, 500], sizeOf(2));
    await done;
    expect(limits).toEqual([]);
  });

  it('stops only when memory stays gone with one page being read', async () => {
    const dip = playing([150, 150, 900, 150, 150], sizeOf(1));
    await dip.done;
    expect(dip.onShort).not.toHaveBeenCalled();
    const gone = playing([150, 150, 150], sizeOf(1));
    await gone.done;
    expect(gone.onShort).toHaveBeenCalledOnce();
  });

  it('carries on at the same size when a measurement fails', async () => {
    const { done, limits } = playing([Number.NaN, Number.NaN], sizeOf(3));
    await done;
    expect(limits).toEqual([]);
  });
});
