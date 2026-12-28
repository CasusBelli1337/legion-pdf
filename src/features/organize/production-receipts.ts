/**
 * What Remove hidden information and Flatten report – pure functions over the
 * counts main sends back, so a receipt can only ever say what the operation
 * actually did (and, for what was kept, what the attorney left unticked).
 */

import type { FlattenDetail, HiddenFinding, ScrubDetail } from '@shared/types';
import { findingName } from './hidden-checklist';

function counted(count: number, one: string, many: string): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

function present<T>(value: T | null): value is T {
  return value !== null;
}

/** Ticked for removal when the checklist opened, so only the attorney can have unticked it. */
function wasUnticked(finding: HiddenFinding): boolean {
  return finding.defaultOn;
}

const LEFT_IN = 'readers of the file can use these, so they stay unless you check them';

/**
 * "Kept by your choice: Comments and markup (4)." only for what the attorney
 * unticked. The rest was never ticked, and nobody chose: it says why it stayed,
 * in the words the checklist gave for it.
 */
function keptLines(kept: readonly HiddenFinding[]): string[] {
  const names = (findings: readonly HiddenFinding[]): string =>
    findings.map(findingName).join(', ');
  const chosen = kept.filter(wasUnticked);
  const left = kept.filter((finding) => !wasUnticked(finding));
  const explained = left.filter((finding) => finding.note !== undefined);
  const plain = left.filter((finding) => finding.note === undefined);
  return [
    ...(chosen.length > 0 ? [`Kept by your choice: ${names(chosen)}.`] : []),
    ...(plain.length > 0 ? [`Kept: ${names(plain)} – ${LEFT_IN}.`] : []),
    ...explained.map((finding) => `Kept: ${findingName(finding)}. ${finding.note ?? ''}`),
  ];
}

/** The footer's version: what was a choice, and what simply was not ticked. */
function keptShort(kept: readonly HiddenFinding[]): string[] {
  const chosen = kept.filter(wasUnticked).length;
  const left = kept.length - chosen;
  return [
    chosen > 0 ? `You chose to keep ${chosen.toLocaleString('en-US')}.` : null,
    left > 0 ? `${counted(left, 'kind was', 'kinds were')} not checked, so kept.` : null,
  ].filter(present);
}

/**
 * Comments or attachments the attorney asked to remove that main still
 * counted in the file afterwards – said, never smoothed over.
 */
function stillThereLines(detail: ScrubDetail, kept: readonly HiddenFinding[]): string[] {
  const keptCategories = kept.map((finding) => finding.category);
  const comments = keptCategories.includes('comments')
    ? 0
    : detail.commentsFound - detail.commentsRemoved;
  const attachments = keptCategories.includes('attachments')
    ? 0
    : detail.attachmentsFound - detail.attachmentsRemoved;
  return [
    comments > 0 ? `${counted(comments, 'comment is', 'comments are')} still in the file.` : null,
    attachments > 0
      ? `${counted(attachments, 'attached file is', 'attached files are')} still in the file.`
      : null,
  ].filter(present);
}

function couldNotCheckLine(line: string): string {
  return line.startsWith('Could not check') ? line : `Could not check: ${line}`;
}

export interface ScrubReceipt {
  /** One or two sentences for the footer. */
  short: string;
  /** What was done, in one sentence: what the strip leads with. */
  conclusion: string;
  /** Everything, line by line, for the strip above the page. */
  details: string[];
}

/**
 * When the check offered nothing to choose, the file was still rewritten (the
 * always-removed items, a new file ID): said exactly, never "nothing was done".
 */
function nothingOfferedLine(detail: ScrubDetail): string {
  return detail.clearedFields.length > 0
    ? 'Properties and metadata were removed; nothing else hidden was found.'
    : 'Nothing hidden was found; the document was not changed.';
}

function removedLine(detail: ScrubDetail, nothingOffered: boolean): string {
  if (nothingOffered) return nothingOfferedLine(detail);
  const removed = detail.clearedFields.length;
  return removed === 0
    ? 'No hidden information was removed; the document was not changed.'
    : `Removed ${counted(removed, 'kind', 'kinds')} of hidden information.`;
}

function shortReceipt(
  detail: ScrubDetail,
  kept: readonly HiddenFinding[],
  stillThere: string[],
  nothingOffered: boolean
) {
  return [
    removedLine(detail, nothingOffered),
    ...keptShort(kept),
    ...stillThere,
    detail.couldNotCheck.length > 0 ? 'Some of the file could not be checked.' : null,
    'The full list is above the page.',
  ]
    .filter(present)
    .join(' ');
}

/**
 * `kept` = the findings the attorney left unticked; `nothingOffered` = the
 * check found nothing to put on the checklist.
 */
export function scrubReceipt(
  detail: ScrubDetail,
  kept: readonly HiddenFinding[] = [],
  nothingOffered = false
): ScrubReceipt {
  const stillThere = stillThereLines(detail, kept);
  return {
    short: shortReceipt(detail, kept, stillThere, nothingOffered),
    conclusion: removedLine(detail, nothingOffered),
    details: [
      ...detail.clearedFields.map((field) => `Removed: ${field}`),
      ...keptLines(kept),
      ...stillThere,
      ...detail.reported,
      ...detail.couldNotCheck.map(couldNotCheckLine),
    ],
  };
}

const FLATTEN_LEAVES_HIDDEN =
  'Flatten does not remove hidden information – use Remove hidden information for that.';

/** "Flattened 5 annotations into the pages. 3 sticky notes were removed, not flattened ..." */
export function flattenReceipt(detail: FlattenDetail): string {
  const links =
    detail.linksKept > 0
      ? `${counted(detail.linksKept, 'link still works', 'links still work')}.`
      : null;
  if (detail.annotationsFlattened === 0 && detail.notesRemoved === 0) {
    return ['There was nothing to flatten – this document has no markups.', links]
      .filter(present)
      .join(' ');
  }
  return [
    detail.annotationsFlattened > 0
      ? `Flattened ${counted(detail.annotationsFlattened, 'markup', 'markups')} into the pages.`
      : null,
    detail.notesRemoved > 0
      ? `${counted(detail.notesRemoved, 'sticky note was', 'sticky notes were')} removed, not ` +
        'flattened – a note is not page content. Undo brings them back.'
      : null,
    links,
    FLATTEN_LEAVES_HIDDEN,
  ]
    .filter(present)
    .join(' ');
}
