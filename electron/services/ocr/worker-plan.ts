/**
 * How many pages to read at once on THIS machine, right now. A pure decision
 * over measured facts, so every kind of machine can be tested from a table;
 * `machine.ts` does the measuring.
 */

/** More than this many concurrent Tesseract processes buys nothing but RAM. */
export const MAX_OCR_WORKERS = 16;

const MB = 1024 * 1024;

/**
 * Budget for one page in flight. Measured with Tesseract 5.3.4 and the bundled
 * 4.1 MB English data on 300 DPI pages, the DPI the app reads at: 124-157 MB
 * peak for Letter, 166 MB for Legal, 253 MB for 11x17. The page's own bitmap in
 * the window adds 32 MB (Letter) to 64 MB (11x17). 400 MB covers the largest of
 * those with margin, because the bundled Windows build itself was not measured.
 */
export const WORKER_MEMORY_BYTES = 400 * MB;

/** Left alone for the window, the document, and whatever else is open. */
export const RESERVED_MEMORY_BYTES = 512 * MB;

/**
 * The same two figures once pages are being read. What a page costs has then
 * been seen rather than guessed (110-170 MB for Letter with its bitmap, 320 MB
 * at most for 11x17), and a wrong step is taken back a second later, so the
 * budget can be closer: with the starting figures an 8 GB laptop with 750 MB
 * free stayed at two pages when three fitted. A page more is started from
 * 700 MB free and one fewer below 450 MB; the gap keeps the number steady.
 */
export const LIVE_WORKER_BYTES = 250 * MB;
export const LIVE_RESERVE_BYTES = 450 * MB;

/** What the machine looks like at one moment. */
export interface MachineFacts {
  /** Logical cores this process may use. */
  cores: number;
  freeMemBytes: number;
  /** 0 = every core busy, 1 = nothing running. */
  idleFraction: number;
}

export interface OcrPlanFacts extends MachineFacts {
  pages: number;
  /** An explicit count from the caller, which outranks the measurements. */
  requested?: number | undefined;
}

/** A whole number of at least 1, whatever nonsense a measurement produced. */
function atLeastOne(value: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
}

/** One core stays with the window, except where that would halve the machine. */
function coreLimit(cores: number): number {
  const usable = atLeastOne(cores);
  return usable > 2 ? usable - 1 : usable;
}

/**
 * The idle cores, but never under a quarter of the machine: the reading is a
 * fraction of a second long, and a passing spike must not hold a 500-page run
 * to one page at a time.
 */
function idleLimit(cores: number, idleFraction: number): number {
  const idle = Number.isFinite(idleFraction) ? Math.min(1, Math.max(0, idleFraction)) : 1;
  return Math.max(atLeastOne(cores / 4), atLeastOne(Math.round(cores * idle)));
}

function memoryLimit(freeMemBytes: number): number {
  return atLeastOne((freeMemBytes - RESERVED_MEMORY_BYTES) / WORKER_MEMORY_BYTES);
}

export interface OcrReplanFacts extends MachineFacts {
  /** Pages not finished yet, those being read among them. */
  pages: number;
  /** Pages being read while the measurement was made: their cost is already in it. */
  running: number;
  /** How many were allowed at once until now. */
  limit: number;
}

/**
 * The same decision while a run is going. What the running pages use no longer
 * shows as free, so the measurement says how many MORE fit, or how many too
 * many there are. It grows one page at a time, because a page that has just
 * started has not taken its memory yet, and shrinks at once.
 *
 * A busy processor stops it growing but never shrinks it: the pages are read
 * below normal priority, so other programs are served first either way.
 */
export function replanOcrWorkers(facts: OcrReplanFacts): number {
  const { cores, freeMemBytes, idleFraction, pages, running, limit } = facts;
  if (!Number.isFinite(freeMemBytes)) return limit;
  const idle = Number.isFinite(idleFraction) ? Math.min(1, Math.max(0, idleFraction)) : 0;
  const moreForMemory = Math.floor((freeMemBytes - LIVE_RESERVE_BYTES) / LIVE_WORKER_BYTES);
  return atLeastOne(
    Math.min(
      limit + 1,
      MAX_OCR_WORKERS,
      atLeastOne(pages),
      coreLimit(cores),
      Math.max(atLeastOne(cores / 4), running + Math.round(cores * idle)),
      running + moreForMemory
    )
  );
}

/** Never below 1, never above the cap or the page count, and never throws. */
export function planOcrWorkers(facts: OcrPlanFacts): number {
  const { cores, freeMemBytes, idleFraction, pages, requested } = facts;
  const ceiling = Math.min(MAX_OCR_WORKERS, atLeastOne(pages));
  if (requested !== undefined && requested > 0) return Math.min(ceiling, atLeastOne(requested));
  return Math.min(
    ceiling,
    coreLimit(cores),
    idleLimit(cores, idleFraction),
    memoryLimit(freeMemBytes)
  );
}
