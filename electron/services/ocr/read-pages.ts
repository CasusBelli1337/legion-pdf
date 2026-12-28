/**
 * The reading half of a run: every page that has not been read yet, as many at
 * once as the machine takes at that moment, each one kept as soon as it is read.
 */

import type { OcrOptions } from '@shared/types';
import type { OcrPageWords } from '@core/ocr';
import { stoppedForMemory } from '@shared/ocr-memory';
import type { ReadPages } from './kept-pages';
import { keepSized } from './live-size';
import { ShortOfMemoryError } from './memory-gate';
import { recognizePage } from './page-worker';
import type { PageJobContext } from './page-worker';
import { PoolSize, runPool } from './pool';
import { planOcrWorkers } from './worker-plan';
import type { MachineFacts } from './worker-plan';

export interface ReadingRun {
  options: OcrOptions;
  /** Pages read before, and where each new one is put. */
  read: ReadPages;
  /** True when the pages read outlive a run that stops. */
  kept: boolean;
  context: Omit<PageJobContext, 'signal'>;
  measureMachine(): Promise<MachineFacts>;
  replanMs?: number | undefined;
  report(done: number, message: string | undefined): void;
}

/** What is being read this instant: the tail of a run has fewer pages than workers. */
function readingNow(workers: number, pagesLeft: number): string | undefined {
  const reading = Math.min(workers, pagesLeft);
  if (reading === 0) return undefined;
  return reading === 1 ? 'Reading 1 page' : `Reading ${reading} pages at once`;
}

function readInOrder({ options, read }: ReadingRun): OcrPageWords[] {
  return options.pages.map((page) => {
    const words = read.get(page);
    if (words === undefined) throw new Error(`Page ${page} was never read, so nothing was added.`);
    return words;
  });
}

/** Reads the pages still missing from `run.read`. Answers all of them, in the order asked. */
export async function readPages(run: ReadingRun, cancel: AbortSignal): Promise<OcrPageWords[]> {
  const { options, read, context, measureMachine } = run;
  const total = options.pages.length;
  const missing = options.pages.filter((page) => !read.has(page));
  if (missing.length === 0) return readInOrder(run);

  let done = total - missing.length;
  const facts = await measureMachine();
  const size = new PoolSize(
    planOcrWorkers({ ...facts, pages: missing.length, requested: options.workers })
  );
  const say = (): void => run.report(done, readingNow(size.limit, total - done));
  const ended = new AbortController();
  const outOfMemory = new AbortController();
  const signal = AbortSignal.any([cancel, outOfMemory.signal]);
  // An explicit count is the caller's to keep, whatever the machine says.
  const sizing =
    options.workers === undefined
      ? keepSized(
          {
            size,
            measureMachine,
            pagesLeft: () => total - done,
            onChange: say,
            onShort: () => outOfMemory.abort(),
            everyMs: run.replanMs,
          },
          AbortSignal.any([ended.signal, signal])
        )
      : undefined;
  say();
  try {
    await runPool(
      missing,
      size,
      async (page) => {
        read.set(page, await recognizePage(page, { ...context, signal }));
        done += 1;
        say();
      },
      signal
    );
  } catch (error) {
    if (!outOfMemory.signal.aborted || cancel.aborted) throw error;
    throw new ShortOfMemoryError(stoppedForMemory({ read: done, total, kept: run.kept }));
  } finally {
    ended.abort();
    await sizing;
  }
  return readInOrder(run);
}
