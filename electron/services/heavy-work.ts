/**
 * The app's own big jobs: which are running, and which have just finished and
 * are still giving their memory back. Opening a 300-page scan leaves hundreds
 * of megabytes held for a minute or so; a text recognition asked for in that
 * minute was refused for memory the app itself was about to free.
 *
 * Every request passes `./ipc/guard.ts`, which runs the ones listed here as
 * jobs, so no handler has to remember to say it is busy. A job that is itself
 * waiting for memory holds none, and is not waited for.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import type { InvokeChannel } from '@shared/ipc';
import type { MemoryHeldBy } from '@shared/ocr-memory';

/** Requests that read or write a whole document, or many of its pages. */
const HEAVY: ReadonlySet<InvokeChannel> = new Set<InvokeChannel>([
  'file:open',
  'ocr:run',
  'ocr:bulk',
  'redact:apply',
  'export:run',
  'ops:merge',
  'ops:split',
  'ops:extract',
  'ops:insertFrom',
  'ops:flatten',
  'ops:inspectHidden',
  'ops:scrubMetadata',
  'stamp:bates',
  'stamp:pageNumbers',
  'stamp:watermark',
]);

/** Measured on an 8 GB laptop: a large scan's opening had given its memory back after 90 seconds. */
export const SETTLE_MS = 120_000;

interface Job {
  isOpening: boolean;
  /** Holding nothing yet: it is waiting for memory itself, or was refused it. */
  isWaiting: boolean;
}

export class HeavyWork {
  private readonly running = new Set<Job>();
  private readonly current = new AsyncLocalStorage<Job>();
  private finishedAt = Number.NEGATIVE_INFINITY;
  private openedAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly now: () => number = () => performance.now()) {}

  async run<T>(channel: InvokeChannel, work: () => Promise<T>): Promise<T> {
    if (!HEAVY.has(channel)) return work();
    const job: Job = { isOpening: channel === 'file:open', isWaiting: false };
    this.running.add(job);
    try {
      return await this.current.run(job, work);
    } finally {
      this.running.delete(job);
      this.noteFinished(job);
    }
  }

  private noteFinished(job: Job): void {
    if (job.isWaiting) return;
    if (job.isOpening) this.openedAt = this.now();
    else this.finishedAt = this.now();
  }

  /** Marks the job this is called from as waiting for memory, or as going ahead. */
  setWaiting(isWaiting: boolean): void {
    const job = this.current.getStore();
    if (job !== undefined) job.isWaiting = isWaiting;
  }

  /** Why memory may be about to come back, seen from the job that asks; null when nothing says so. */
  heldBy(): MemoryHeldBy | null {
    const mine = this.current.getStore();
    if (this.now() - this.openedAt < SETTLE_MS) return 'opening';
    const others = [...this.running].filter((job) => job !== mine && !job.isWaiting);
    if (others.length > 0 || this.now() - this.finishedAt < SETTLE_MS) return 'other-work';
    return null;
  }
}

/** One for the process: the guard and the memory gate must share it. */
export const heavyWork = new HeavyWork();
