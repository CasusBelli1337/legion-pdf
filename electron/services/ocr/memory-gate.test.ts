/**
 * A scan refused a few seconds after it was opened ran a minute later with
 * nothing closed: the app's own opening work still held the memory. The gate
 * now waits for that – and still refuses a scan that will not fit.
 */

import { describe, expect, it, vi } from 'vitest';
import type { MemoryHeldBy } from '@shared/ocr-memory';
import { shortageFor } from './memory-gate';
import type { GateOptions, HeldMemory } from './memory-gate';
import { memoryToWrite } from './memory-plan';

const MB = 1024 * 1024;
const SCAN = { fileBytes: 60 * MB, pages: 304 };
const NEEDED = memoryToWrite(SCAN);

/** Free memory look by look (the last value repeats), and what holds it look by look. */
function gate(free: number[], reasons: (MemoryHeldBy | null)[], appBytes = 2_000 * MB) {
  let look = -1;
  const at = <T>(values: T[]): T => values[Math.min(Math.max(look, 0), values.length - 1)] as T;
  const setWaiting = vi.fn();
  const held: HeldMemory = { heldBy: () => at(reasons), bytes: () => appBytes, setWaiting };
  const onWait = vi.fn();
  const controller = new AbortController();
  const options: GateOptions = {
    measureMachine: async () => {
      look += 1;
      return { cores: 4, idleFraction: 1, freeMemBytes: at(free) };
    },
    lookAgainMs: 0,
    signal: controller.signal,
    held,
    onWait,
  };
  return { options, onWait, setWaiting, controller, looks: () => look + 1 };
}

const times = <T>(count: number, value: T): T[] => Array.from({ length: count }, () => value);

describe('a scan that does not fit right now', () => {
  it('waits, saying why, while the document’s own opening holds the memory', async () => {
    const run = gate([...times(60, 440 * MB), NEEDED], ['opening']);
    expect(await shortageFor(SCAN, run.options)).toBeNull();
    expect(run.looks()).toBe(61);
    expect(run.onWait.mock.calls).toEqual([['opening']]);
    expect(run.setWaiting.mock.calls).toEqual([[true], [false]]);
  });

  it('waits for another job to end, and says so when that is the reason', async () => {
    const reasons: MemoryHeldBy[] = [...times(20, 'opening' as const), 'other-work'];
    const run = gate([...times(40, 440 * MB), NEEDED], reasons);
    expect(await shortageFor(SCAN, run.options)).toBeNull();
    expect(run.onWait.mock.calls).toEqual([['opening'], ['other-work']]);
  });

  it('is refused once everything has settled and it still does not fit', async () => {
    const run = gate([440 * MB], [...times(30, 'opening' as const), null]);
    expect(await shortageFor(SCAN, run.options)).toEqual({
      neededBytes: NEEDED,
      freeBytes: 440 * MB,
    });
    expect(run.looks()).toBe(36);
    expect(run.setWaiting).not.toHaveBeenCalledWith(false);
  });

  it('is refused after the usual few seconds when nothing of the app’s own is in the way', async () => {
    const run = gate([440 * MB], [null]);
    expect(await shortageFor(SCAN, run.options)).not.toBeNull();
    expect(run.looks()).toBe(6);
    expect(run.onWait).not.toHaveBeenCalled();
  });

  it('is not made to wait when even all the app holds would not be enough', async () => {
    const run = gate([100 * MB], ['opening'], 200 * MB);
    expect(await shortageFor(SCAN, run.options)).not.toBeNull();
    expect(run.looks()).toBe(6);
    expect(run.onWait).not.toHaveBeenCalled();
  });

  it('never waits for ever, whatever the rest of the app is doing', async () => {
    const run = gate([440 * MB], ['other-work']);
    expect(await shortageFor(SCAN, run.options)).not.toBeNull();
    expect(run.looks()).toBe(600);
  });

  it('stops looking at once on Cancel', async () => {
    const run = gate([440 * MB], ['opening']);
    run.onWait.mockImplementation(() => run.controller.abort());
    expect(await shortageFor(SCAN, run.options)).toBeNull();
    expect(run.looks()).toBe(1);
  });
});
