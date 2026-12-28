/**
 * The question asked before a scan is started and again before its text is
 * written: does what comes next fit in the memory that is free right now?
 */

import { setTimeout as delay } from 'node:timers/promises';
import { fitsIn, memoryToWrite } from './memory-plan';
import type { ScanSize } from './memory-plan';
import type { MachineFacts } from './worker-plan';
import type { MemoryHeldBy, MemoryShortage } from '@shared/ocr-memory';

/** The run stopped, or never started, because it would not have fitted. Worded for the attorney. */
export class ShortOfMemoryError extends Error {
  readonly code = 'SHORT_OF_MEMORY';
  constructor(message: string) {
    super(message);
    this.name = 'ShortOfMemoryError';
  }
}

/** A page just finished gives its memory back over the next few seconds. */
const LOOKS = 6;
export const LOOK_AGAIN_MS = 1_000;
/** However long the app's other work goes on, the question is answered by then. */
const LONGEST_WAIT_LOOKS = 600;

/** What the rest of the app is holding, and may be about to give back. */
export interface HeldMemory {
  /** Why memory may come back by itself; null when nothing says it will. */
  heldBy(): MemoryHeldBy | null;
  /** All the app is using: no wait can give back more than this. */
  bytes(): number;
  /** Told while the run holds nothing because it waits, so no other run waits for it. */
  setWaiting(isWaiting: boolean): void;
}

export interface GateOptions {
  measureMachine(): Promise<MachineFacts>;
  lookAgainMs?: number | undefined;
  signal: AbortSignal;
  held?: HeldMemory | undefined;
  /** Called as a wait for the app's own memory begins, and when what it waits for changes. */
  onWait?(heldBy: MemoryHeldBy): void;
}

/**
 * Why it is worth waiting longer, or null when it is not: nothing of the app's
 * own is about to be given back, or giving back all of it would not be enough.
 */
function reasonToWait(
  held: HeldMemory | undefined,
  freeBytes: number,
  neededBytes: number
): MemoryHeldBy | null {
  const heldBy = held?.heldBy() ?? null;
  if (held === undefined || heldBy === null) return null;
  return fitsIn(freeBytes + held.bytes(), neededBytes) ? heldBy : null;
}

/**
 * Null when there is room to write this scan's text, else what is missing.
 * Looks for a few seconds; while the app's own opening of the document, or
 * another of its jobs, is what holds the memory, it goes on looking until that
 * has settled, and then for those few seconds more.
 */
export async function shortageFor(
  scan: ScanSize,
  options: GateOptions
): Promise<MemoryShortage | null> {
  const { held } = options;
  held?.setWaiting(true);
  const shortage = await lookForRoom(memoryToWrite(scan), options);
  // A run refused or canceled here ends as one that held nothing.
  if (shortage === null && !options.signal.aborted) held?.setWaiting(false);
  return shortage;
}

async function lookForRoom(
  neededBytes: number,
  options: GateOptions
): Promise<MemoryShortage | null> {
  const { signal, held } = options;
  const pause = options.lookAgainMs ?? LOOK_AGAIN_MS;
  const say = onChange(options.onWait);
  let freeBytes = 0;
  let looksLeft = LOOKS;
  for (let look = 0; looksLeft > 0 && look < LONGEST_WAIT_LOOKS; look += 1) {
    if (look > 0) await delay(pause, undefined, { signal }).catch(() => undefined);
    if (signal.aborted) return null;
    freeBytes = (await options.measureMachine()).freeMemBytes;
    if (fitsIn(freeBytes, neededBytes)) return null;
    const reason = reasonToWait(held, freeBytes, neededBytes);
    looksLeft = reason === null ? looksLeft - 1 : LOOKS;
    say(reason);
  }
  return { neededBytes, freeBytes };
}

/** Tells `listener` a reason once, and again only when it is another one. */
function onChange(listener: GateOptions['onWait']): (reason: MemoryHeldBy | null) => void {
  let told: MemoryHeldBy | null = null;
  return (reason) => {
    if (reason === null || reason === told) return;
    told = reason;
    listener?.(reason);
  };
}
