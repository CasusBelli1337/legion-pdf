/**
 * What is said when a scan does not fit in the memory this computer has free.
 * The sentences live here because the panel has to recognize them after they
 * have crossed from the main process as plain text.
 */

import { countOf } from './plural';

const MB = 1024 * 1024;
const LEAD = 'There is not enough free memory';
const ADVICE = 'Close other programs and try again.';

/** "about 950 MB", "about 1.4 GB": to two figures, never more exact than the estimate is. */
function about(bytes: number): string {
  const mb = Math.max(10, Math.ceil(bytes / MB / 10) * 10);
  return mb >= 1000 ? `about ${(mb / 1000).toFixed(1)} GB` : `about ${mb} MB`;
}

export interface MemoryShortage {
  neededBytes: number;
  freeBytes: number;
}

function needs({ neededBytes, freeBytes }: MemoryShortage): string {
  return `it needs ${about(neededBytes)} and this computer has ${about(freeBytes)} free right now`;
}

/** Said before any page is read. */
export function tooLargeToStart(shortage: MemoryShortage): string {
  return (
    `${LEAD} to recognize this scan: ${needs(shortage)}. It was not started. ${ADVICE} If ` +
    'that does not free enough, split the document into smaller files and recognize each one.'
  );
}

/** What became of the pages read before the run stopped. */
export interface PagesRead {
  read: number;
  total: number;
  /** True when "Try again" goes on from here; a run off disk or inside another job starts over. */
  kept: boolean;
}

function readSoFar({ read, total }: PagesRead): string {
  if (read < total) return `Of ${countOf(total, 'page')}, ${read} had been read`;
  return total === 1 ? 'The page had been read' : `All ${countOf(total, 'page')} had been read`;
}

function fateOf(pages: PagesRead): string {
  if (!pages.kept) return `${readSoFar(pages)}; no text was added to any page. ${ADVICE}`;
  const next =
    pages.read === pages.total
      ? 'Close other programs and try again: only this last step is left.'
      : 'Close other programs and try again: it goes on from there.';
  return (
    `${readSoFar(pages)}, and what was read is kept while this document stays open. ${next} ` +
    'No text has been added to the document yet.'
  );
}

/** Said when the pages are read but writing the text would not fit. */
export function tooLargeToFinish(shortage: MemoryShortage, pages: PagesRead): string {
  return `${LEAD} to add the searchable text: ${needs(shortage)}. ${fateOf(pages)}`;
}

/** Said when memory ran out while pages were being read. */
export function stoppedForMemory(pages: PagesRead): string {
  return `${LEAD} left to go on reading, so recognition stopped. ${fateOf(pages)}`;
}

/** True for any of the sentences above, however much was wrapped around it on the way. */
export function isShortOfMemory(message: string): boolean {
  return message.includes(LEAD);
}
