/**
 * "Remove hidden information" (F-9): everything a document carries that is not
 * drawn on its pages, taken out so it cannot be recovered from the saved file.
 *
 * Removal here means the bytes are gone, not hidden: the carriers are unhooked
 * (scrub-carriers.ts), then the save drops every object nothing reaches any
 * more and writes the file as ONE revision (scrub-reachable.ts) — so earlier
 * saved versions, deleted comments and replaced pages do not ride along. The
 * output is re-opened and proved before it is returned (`proveScrubbed`).
 *
 * What is found and deliberately left (visible text, bookmarks, form values,
 * layers that are switched off) is reported in words, never implied gone.
 */

import type { PDFDocument } from 'pdf-lib';
import { countOf } from '@shared/plural';
import type {
  ForcedRemoval,
  HiddenCategory,
  HiddenInfoSummary,
  OpResult,
  ScrubDetail,
  ScrubMetadataOptions,
} from '@shared/types';
import { countAttachments } from './attachments';
import { finish, loadPdf } from './pdf-io';
import {
  clearFieldDefaults,
  clearXfa,
  clearInfoDictionary,
  clearMetadataEverywhere,
  renewFileId,
} from './scrub-carriers';
import { removeAlways } from './scrub-always';
import { removeChosen } from './scrub-choices';
import { countComments } from './scrub-comments';
import { DEFAULT_ON, hiddenFindings } from './scrub-findings';
import { LAYER_CATEGORIES, LayersChangedPagesError } from './scrub-layers-choice';
import { proveScrubbed } from './scrub-proof';
import { pruneUnreachable, unreachableRefs } from './scrub-reachable';
import { pagesPhrase, reportLeftInPlace } from './scrub-report';
import { scanHiddenText, type HiddenCheck, type HiddenTextScan } from './scrub-text';
import { forcedLines, forcedRemovalOf } from './scrub-text-force-receipt';
import { removeDoubtedText } from './scrub-text-force';

/** Saved versions in a file: each incremental save appends one `startxref`. */
export function revisionCount(bytes: Uint8Array): number {
  const raw = Buffer.from(bytes).toString('latin1');
  return Math.max(1, raw.split('startxref').length - 1);
}

interface Removals {
  cleared: string[];
  attachmentsRemoved: number;
  commentsRemoved: number;
  unchecked: string[];
  proof: string | null;
}

/**
 * Which checklist lines to carry out. With no checklist (an older caller, the
 * one-click path) the defaults apply, except that comments and attachments
 * follow their own flags as they always have.
 */
export function chosenCategories(options: ScrubMetadataOptions): Set<HiddenCategory> {
  if (options.remove !== undefined) return new Set(options.remove);
  const chosen = new Set(DEFAULT_ON);
  if (options.removeComments !== true) chosen.delete('comments');
  if (!options.removeAttachments) chosen.delete('attachments');
  return chosen;
}

/** Properties and metadata: removed on every run, never a choice. */
function clearProperties(document: PDFDocument, options: ScrubMetadataOptions): string[] {
  const fields = options.clearInfoDict ? clearInfoDictionary(document) : [];
  return [
    ...(fields.length > 0 ? [`Document properties (${fields.join(', ')})`] : []),
    ...(options.clearXmp ? clearMetadataEverywhere(document) : []),
    ...(clearXfa(document) ? ['XFA form data'] : []),
    ...(clearFieldDefaults(document) > 0 ? ['Form field default values'] : []),
  ];
}

async function removeCarriers(
  document: PDFDocument,
  options: ScrubMetadataOptions,
  chosen: ReadonlySet<HiddenCategory>,
  check: HiddenCheck | undefined
): Promise<Removals> {
  const removed = await removeChosen(document, chosen, check);
  const always = removeAlways(document);
  return {
    cleared: [...clearProperties(document, options), ...removed.cleared, ...always.cleared],
    unchecked: [...removed.unchecked, ...always.unchecked],
    attachmentsRemoved: removed.attachments,
    commentsRemoved: removed.comments,
    proof: removed.proof,
  };
}

/** Comments and attachments the attorney chose to keep, said so they are not mistaken for gone. */
function keptByChoice(comments: number, attachments: number): string[] {
  const kept = (count: number, noun: string): string =>
    `${countOf(count, noun)} ${count === 1 ? 'was' : 'were'} kept – still in the file.`;
  return [
    ...(comments > 0 ? [kept(comments, 'comment')] : []),
    ...(attachments > 0 ? [kept(attachments, 'attachment')] : []),
  ];
}

function encryptionNote(document: PDFDocument): string[] {
  return document.context.trailerInfo.Encrypt === undefined
    ? []
    : ['This file is still encrypted, so its contents could not all be checked.'];
}

function leftoverLines(revisionsBefore: number, unreferenced: number): string[] {
  return [
    ...(revisionsBefore > 1 ? [`Earlier saved versions of the file (${revisionsBefore - 1})`] : []),
    ...(unreferenced > 0 ? [`Leftover pieces nothing uses any more (${unreferenced})`] : []),
  ];
}

interface AtRequest {
  cleared: string[];
  reported: string[];
  forced: ForcedRemoval | null;
  scan: HiddenTextScan;
}

/**
 * "Remove this text too": the passages the attorney chose although they could
 * not be checked. Afterwards – asked or not – the look is repeated, so that
 * everything the receipt says is said of the file as it now is: a passage
 * that was just removed is not listed as still in the file, and what drawing
 * showed to be visible is not listed as text nobody can see.
 */
async function atRequest(
  document: PDFDocument,
  options: ScrubMetadataOptions,
  check: HiddenCheck | undefined
): Promise<AtRequest> {
  const asked = options.removePassages ?? [];
  if (asked.length === 0) {
    const scan = await scanHiddenText(document, check);
    return { cleared: [], reported: [], forced: null, scan };
  }
  const outcome = await removeDoubtedText(document, asked, check);
  return {
    ...forcedLines(outcome),
    forced: forcedRemovalOf(outcome),
    scan: await scanHiddenText(document, check),
  };
}

/**
 * `check`, when it can draw pages, has every page judged by the render test
 * before anything is removed and every removal of hidden text, pictures or
 * layers proved by drawing the page again (scrub-render-test.ts, -proof.ts,
 * scrub-layers-choice.ts).
 *
 * A layer removal that changed a page's picture is not kept: the run starts
 * over from the same bytes without the layer lines, and the receipt says so.
 */
export async function scrubMetadata(
  bytes: Uint8Array,
  options: ScrubMetadataOptions,
  check?: HiddenCheck
): Promise<OpResult<ScrubDetail>> {
  const chosen = chosenCategories(options);
  try {
    return await scrubOnce(bytes, options, chosen, check, []);
  } catch (error) {
    if (!(error instanceof LayersChangedPagesError)) throw error;
    for (const [category] of LAYER_CATEGORIES) chosen.delete(category);
    return scrubOnce(bytes, options, chosen, check, [error.message]);
  }
}

async function scrubOnce(
  bytes: Uint8Array,
  options: ScrubMetadataOptions,
  chosen: ReadonlySet<HiddenCategory>,
  check: HiddenCheck | undefined,
  said: readonly string[]
): Promise<OpResult<ScrubDetail>> {
  const document = await loadPdf(bytes);
  const pagesIn = document.getPageCount();
  const revisionsBefore = revisionCount(bytes);
  const attachmentsFound = countAttachments(document);
  const commentsFound = countComments(document);
  // Counted before anything is unhooked: the leftovers the file ARRIVED with,
  // not the properties and metadata this run just removed.
  const unreferencedRemoved = unreachableRefs(document.context).length;

  const removals = await removeCarriers(document, options, chosen, check);
  const request = await atRequest(document, options, check);
  const { scan } = request;
  removals.cleared.push(...request.cleared);
  renewFileId(document);
  pruneUnreachable(document);
  removals.cleared.push(...leftoverLines(revisionsBefore, unreferencedRemoved));

  const detail: ScrubDetail = {
    clearedFields: removals.cleared,
    attachmentsFound,
    attachmentsRemoved: removals.attachmentsRemoved,
    commentsFound,
    commentsRemoved: removals.commentsRemoved,
    revisionsBefore,
    unreferencedRemoved,
    reported: [
      ...keptByChoice(
        commentsFound - removals.commentsRemoved,
        attachmentsFound - removals.attachmentsRemoved
      ),
      ...encryptionNote(document),
      ...request.reported,
      ...reportLeftInPlace(document, chosen, scan, request.forced?.changedPages ?? []),
    ],
    couldNotCheck: [
      ...scan.couldNotCheck.map((item) => `${item.reason} (${pagesPhrase(item.pages)})`),
      ...removals.unchecked,
      ...said,
    ],
    ...(removals.proof === null ? {} : { proof: removals.proof }),
    ...(scan.passages.length === 0 ? {} : { passages: scan.passages }),
    ...(request.forced === null ? {} : { forced: request.forced }),
  };
  return sealed(document, bytes, options, detail, pagesIn);
}

async function sealed(
  document: PDFDocument,
  bytes: Uint8Array,
  options: ScrubMetadataOptions,
  detail: ScrubDetail,
  pagesIn: number
): Promise<OpResult<ScrubDetail>> {
  if (detail.clearedFields.length === 0) {
    // Nothing to remove: the very same bytes go back, so the document is not
    // marked as changed and no Undo step appears (doc-store setBytes).
    await proveScrubbed(bytes, options);
    return { bytes, pagesIn, pagesOut: pagesIn, detail };
  }
  const result = await finish(document, pagesIn, pagesIn, detail, 'cleaned document');
  await proveScrubbed(result.bytes, options);
  return result;
}

/** What the attorney can be offered before anything is removed. Changes nothing. */
export async function inspectHiddenInformation(
  bytes: Uint8Array,
  check?: HiddenCheck
): Promise<HiddenInfoSummary> {
  const document = await loadPdf(bytes);
  const comments = countComments(document);
  const attachments = countAttachments(document);
  return { comments, attachments, ...(await hiddenFindings(document, check)) };
}
