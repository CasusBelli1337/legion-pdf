/**
 * Term accounting for the verification pass: what each term counted before
 * the burn, what it counts now, and whether the marked copies are proved gone.
 *
 * Two independent counters. The byte scan (residue-scan.ts) reads every stream
 * in every encoding; the drawn counter (glyph-count.ts) reads the pages
 * through their fonts, for text that was never a string of letters in the
 * file. A marked term that NEITHER counter could find in the source is never a
 * pass: "zero before, zero after" proves nothing, and the attorney is told the
 * redaction could not be proved rather than that it worked.
 */

import type { PDFDocument } from 'pdf-lib';
import type { RedactedTerm } from '@shared/types';
import { loadPdf } from '@core/ops';
import { countDrawnTerms } from './glyph-count';
import { countEachOccurrence } from './residue-scan';

/**
 * One term, with what the SOURCE document held and how much of it was marked.
 * Both numbers are taken before anything is destroyed; the pass supplies the
 * third by counting the output for itself.
 */
export interface VerifyTarget {
  /** The term as the attorney marked it. */
  text: string;
  /** Occurrences the source held, counted by the byte scan over every encoding. */
  occurrencesBefore: number;
  /** Instances of it the attorney marked. Zero means "prove it is absent". */
  markedInstances: number;
  /** Set when the byte scan saw none: occurrences drawn on the source pages. */
  drawnBefore?: number;
}

export interface TermFinding extends RedactedTerm {
  /** True when the marked copies of this term really are gone. */
  proved: boolean;
}

/**
 * The verdict for one term from one counter. The demand is capped at what the
 * counter saw: a hit pdfjs found by joining runs is real, yet may never have
 * been one countable string, and demanding more than was ever counted would
 * refuse honest redactions.
 */
function judge(text: string, before: number, remaining: number, marked: number): TermFinding {
  const destroyed = Math.max(0, before - remaining);
  const required = Math.min(marked, before);
  const uncountable = marked > 0 && before === 0;
  const proved = uncountable ? false : required > 0 ? destroyed >= required : remaining === 0;
  return { text, before, remaining, marked, proved };
}

/** Every term judged against the output, each by the counter that could see it. */
export async function checkTerms(
  bytes: Uint8Array,
  document: PDFDocument,
  targets: readonly VerifyTarget[]
): Promise<TermFinding[]> {
  const counted = countEachOccurrence(
    bytes,
    targets.map((target) => target.text)
  );
  // Every term is read through the fonts as well: a text layer written back
  // by text recognition is glyph-coded, so the byte scan alone would report
  // "0 copies left" while a reader can still find one.
  const drawn = await countDrawnTerms(
    document,
    targets.map((target) => target.text)
  );
  return targets.map((target) => {
    const bytesLeft = counted.get(target.text) ?? 0;
    const drawnLeft = drawn.get(target.text) ?? 0;
    const finding =
      target.drawnBefore !== undefined
        ? judge(target.text, target.drawnBefore, drawnLeft, target.markedInstances)
        : judge(target.text, target.occurrencesBefore, bytesLeft, target.markedInstances);
    // What the receipt says is left is the higher count of the two readers.
    const remaining = Math.max(bytesLeft, drawnLeft);
    const absentProved = target.markedInstances > 0 || remaining === 0;
    return { ...finding, remaining, proved: finding.proved && absentProved };
  });
}

/**
 * What the SOURCE document held, per term, so the output can be compared with
 * it. Built before a single page is burned — after the rebuild there is nothing
 * left to count. A marked term the byte scan cannot see is counted again
 * through the fonts.
 */
export async function censusOf(
  bytes: Uint8Array,
  strings: readonly string[],
  markedInstances: ReadonlyMap<string, number>
): Promise<VerifyTarget[]> {
  const counted = countEachOccurrence(bytes, strings);
  const targets: VerifyTarget[] = strings.map((text) => ({
    text,
    occurrencesBefore: counted.get(text) ?? 0,
    markedInstances: markedInstances.get(text.trim().toLowerCase()) ?? 0,
  }));
  const unseen = targets.filter(
    (target) => target.occurrencesBefore === 0 && target.markedInstances > 0
  );
  if (unseen.length === 0) return targets;
  const drawn = await countDrawnTerms(
    await loadPdf(bytes, 'document being redacted'),
    unseen.map((target) => target.text)
  );
  for (const target of unseen) target.drawnBefore = drawn.get(target.text) ?? 0;
  return targets;
}
