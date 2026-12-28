/**
 * The worker pool. Many Tesseract processes at once is the point of local OCR —
 * a 214-page scan should use the whole machine, not trickle through one at a
 * time. How many is `worker-plan.ts`'s decision, and it may change while the
 * run goes on (`PoolSize`). The pool itself owns no Tesseract knowledge: it
 * hands out queued items, stops on the first failure, and drains on cancel.
 *
 * Failure is deliberately fail-fast and loud. A half-OCR'd document that
 * reports success is the exact failure this codebase refuses to ship.
 */

import { OcrCancelledError } from './tesseract-cli';
import { countOf } from '@shared/plural';

/** Throws if the run has been cancelled — call before starting real work. */
export function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted === true) throw new OcrCancelledError();
}

/** How many items may be in flight, changeable while a pool runs over them. */
export class PoolSize {
  /** Kept by the pool that runs with this size. */
  inFlight = 0;
  private wake: () => void = () => undefined;

  constructor(private allowed: number) {}

  get limit(): number {
    return this.allowed;
  }

  /** Growing starts more at once; shrinking lets what is in flight finish. */
  resize(limit: number): void {
    this.allowed = Math.max(1, limit);
    this.wake();
  }

  onResize(wake: () => void): void {
    this.wake = wake;
  }
}

/**
 * Run `worker` over every item with at most `concurrency` in flight. Results
 * keep the input order. The first rejection stops the queue and is rethrown
 * once every in-flight worker has settled, so nothing is left dangling.
 */
export async function runPool<I, O>(
  items: readonly I[],
  concurrency: number | PoolSize,
  worker: (item: I, index: number) => Promise<O>,
  signal?: AbortSignal
): Promise<O[]> {
  const size =
    typeof concurrency === 'number' ? new PoolSize(Math.max(1, concurrency)) : concurrency;
  const results = new Array<O>(items.length);
  const jobs = items.entries();
  let finished = 0;
  let failure: unknown = null;

  await new Promise<void>((settled) => {
    const start = async (index: number, item: I): Promise<void> => {
      try {
        results[index] = await worker(item, index);
        finished += 1;
      } catch (error) {
        failure ??= error;
      }
      size.inFlight -= 1;
      fill();
    };
    const fill = (): void => {
      if (signal?.aborted === true) failure ??= new OcrCancelledError();
      while (failure === null && size.inFlight < size.limit) {
        const job = jobs.next();
        if (job.done === true) break;
        size.inFlight += 1;
        void start(...job.value);
      }
      if (size.inFlight === 0) settled();
    };
    size.onResize(fill);
    fill();
  });

  if (failure !== null) throw failure;
  if (finished !== items.length) {
    throw new Error(
      `The OCR pool returned ${countOf(finished, 'result')} for ${countOf(items.length, 'page')}.`
    );
  }
  return results;
}
