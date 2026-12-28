/**
 * Turning a drop into paths main has agreed to open, without ever dropping a
 * file silently. Main takes at most CLAIM_BATCH files in one claim (its schema
 * refuses a longer list outright), so a larger drop is claimed in batches;
 * and whatever main does not grant – a file that changed under the drop, a
 * refused claim, a batch that failed – is counted and said.
 */

/** The most files `file:claimDrops` accepts in one call (electron/ipc/schemas/file.ts). */
export const CLAIM_BATCH = 200;

export interface ClaimedDrop {
  paths: string[];
  /** What to tell the attorney, or null when every dropped PDF is opening. */
  notice: string | null;
}

function noticeFor(dropped: number, granted: number): string | null {
  const missing = dropped - granted;
  if (missing <= 0) return null;
  if (dropped === 1) return 'The dropped file could not be opened – use Open instead.';
  return `${missing} of the ${dropped} dropped files could not be opened – use Open for ${missing === 1 ? 'that one' : 'those'}.`;
}

/** Claims every dropped PDF, batch by batch. Never rejects: a failed batch is counted as not opened. */
export async function claimDroppedPdfs<T>(
  pdfs: readonly T[],
  claim: (files: T[]) => Promise<string[]>
): Promise<ClaimedDrop> {
  const paths: string[] = [];
  for (let start = 0; start < pdfs.length; start += CLAIM_BATCH) {
    const granted = await claim(pdfs.slice(start, start + CLAIM_BATCH)).catch(() => []);
    paths.push(...granted);
  }
  return { paths, notice: noticeFor(pdfs.length, paths.length) };
}
