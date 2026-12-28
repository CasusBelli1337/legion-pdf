/**
 * Keeps a run sized to the machine as it is now, not as it was when the file
 * had just been opened and memory was at its shortest.
 */

import { setTimeout as delay } from 'node:timers/promises';
import { STOP_READING_BYTES } from './memory-plan';
import type { PoolSize } from './pool';
import { replanOcrWorkers } from './worker-plan';
import type { MachineFacts } from './worker-plan';

/** Long enough for a page that has just started to show in the free memory. */
export const REPLAN_MS = 1_000;
/** Measurements in a row that must agree memory is gone: one dip is not a reason to stop. */
const SHORT_READINGS = 3;

export interface LiveSizeOptions {
  size: PoolSize;
  measureMachine(): Promise<MachineFacts>;
  pagesLeft(): number;
  onChange(): void;
  /** Memory has run out with a single page being read. */
  onShort(): void;
  everyMs?: number | undefined;
}

/** One measurement's worth of the decision, and what has to be remembered between two. */
class Sizing {
  private hadRoom = false;
  private shortReadings = 0;

  constructor(private readonly options: LiveSizeOptions) {}

  resizeTo(facts: MachineFacts): void {
    const { size, pagesLeft, onChange } = this.options;
    const { limit, inFlight: running } = size;
    const wanted = replanOcrWorkers({ ...facts, running, limit, pages: pagesLeft() });
    // Between two pages memory looks freer than it is, so room for one more must show twice.
    const isConfirmed = wanted <= limit || this.hadRoom;
    this.hadRoom = wanted > limit && !this.hadRoom;
    if (wanted === limit || !isConfirmed) return;
    size.resize(wanted);
    onChange();
  }

  /** Memory is gone, with a single page being read, and not just for a moment. */
  isOutOfMemory({ freeMemBytes }: MachineFacts): boolean {
    const isShort = this.options.size.inFlight <= 1 && freeMemBytes < STOP_READING_BYTES;
    this.shortReadings = isShort ? this.shortReadings + 1 : 0;
    return this.shortReadings >= SHORT_READINGS;
  }
}

/** Re-measures until `signal` ends it. Never rejects: a failed measurement changes nothing. */
export async function keepSized(options: LiveSizeOptions, signal: AbortSignal): Promise<void> {
  const { measureMachine, onShort, everyMs = REPLAN_MS } = options;
  const sizing = new Sizing(options);
  for (;;) {
    await delay(everyMs, undefined, { signal }).catch(() => undefined);
    if (signal.aborted) return;
    const facts = await measureMachine().catch(() => null);
    if (facts === null || signal.aborted) continue;
    sizing.resizeTo(facts);
    if (sizing.isOutOfMemory(facts)) return onShort();
  }
}
