/**
 * The question asked before a scan is started and again before its text is
 * written: does what comes next fit in the memory that is free right now?
 */

import { setTimeout as delay } from 'node:timers/promises';
import { fitsIn, memoryToWrite } from './memory-plan';
import type { ScanSize } from './memory-plan';
import type { MachineFacts } from './worker-plan';
import type { MemoryShortage } from '@shared/ocr-memory';

/** The run stopped, or never started, because it would not have fitted. Worded for the attorney. */
export class ShortOfMemoryError extends Error {
  readonly code = 'SHORT_OF_MEMORY';
  constructor(message: string) {
    super(message);
    this.name = 'ShortOfMemoryError';
  }
}

/** A file just opened, or a page just finished, gives memory back over the next few seconds. */
const LOOKS = 6;
export const LOOK_AGAIN_MS = 1_000;

export interface GateOptions {
  measureMachine(): Promise<MachineFacts>;
  lookAgainMs?: number | undefined;
  signal: AbortSignal;
}

/** Null when there is room to write this scan's text, else what is missing. */
export async function shortageFor(
  scan: ScanSize,
  { measureMachine, lookAgainMs = LOOK_AGAIN_MS, signal }: GateOptions
): Promise<MemoryShortage | null> {
  const neededBytes = memoryToWrite(scan);
  let freeBytes = 0;
  for (let look = 0; look < LOOKS && !signal.aborted; look += 1) {
    if (look > 0) await delay(lookAgainMs, undefined, { signal }).catch(() => undefined);
    freeBytes = Math.max(freeBytes, (await measureMachine()).freeMemBytes);
    if (fitsIn(freeBytes, neededBytes)) return null;
  }
  return signal.aborted ? null : { neededBytes, freeBytes };
}
