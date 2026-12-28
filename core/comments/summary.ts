/**
 * Building a comments summary file from the document's own bytes.
 *
 * The comments are read from the file, not taken from the screen, and the
 * count must match what the panel was showing when the attorney pressed
 * Export: a mismatch means the document changed in between, and a summary of
 * a different set of comments than the one on screen is refused, not saved.
 */

import type { CommentSummaryOptions } from '@shared/types';
import { listComments } from './note-checks';
import { summaryOf } from './summary-model';
import { summaryDocx } from './summary-docx';
import { summaryPdf } from './summary-pdf';
import { countOf } from '@shared/plural';

export interface BuiltSummary {
  bytes: Uint8Array;
  rows: number;
  unprintable: number;
}

export async function buildCommentSummary(
  pdf: Uint8Array,
  options: CommentSummaryOptions,
  documentName: string,
  now: Date = new Date()
): Promise<BuiltSummary> {
  const summary = summaryOf(await listComments(pdf), documentName, options.filter, now);
  if (summary.rows.length !== options.expectedRows) {
    throw new Error(
      `The document now has ${countOf(summary.rows.length, 'matching comment')}, not the ` +
        `${options.expectedRows} the panel showed. Nothing was saved – try the export again.`
    );
  }
  if (options.format === 'docx') {
    return { bytes: await summaryDocx(summary), rows: summary.rows.length, unprintable: 0 };
  }
  const result = await summaryPdf(summary);
  return { bytes: result.bytes, rows: result.detail.rows, unprintable: result.detail.unprintable };
}
