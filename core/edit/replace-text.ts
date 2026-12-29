/**
 * Rewriting a paragraph the page already carries — the write half of text
 * editing, and the deferred stretch goal of the whole product.
 *
 * The paragraph the attorney opened is found again (and must still read the
 * same), and the typed words are matched against the words already there. Lines
 * whose words did not change are not touched. The lines that did change have
 * their glyphs deleted from the page's own operators and are drawn back in the
 * paragraph's frame — same edges, same baselines, each word in the face, size
 * and colour it had (or its neighbour had). A word the document's font cannot
 * spell is set in the closest built-in face, and the detail names the
 * characters that forced it. Never a silent font swap.
 *
 * The result is proved on the SAVED bytes (prove-edit.ts): everything else on
 * the page is still exactly where it was, and what was added reads back as
 * what was typed.
 */

import type { OpResult, ReplaceTextDetail, ReplaceTextOptions } from '@shared/types';
import { finish, loadPdf } from '../ops/pdf-io';
import { privatizePageContents } from '../stamps/page-contents';
import { drawPlan } from './emit-text';
import { decoderFor, readPageText, type PageText } from './inspect-text';
import { appendToPage, placeInStream } from './place-text';
import { planEdit, type Plan } from './plan-edit';
import { inlineReplacementCount } from './marked-content';
import { EditNotProvedError, proveEdit, proveSyntax, type EditClaim } from './prove-edit';
import { copyNotes } from './copy-notes';
import { followEdit } from './copy-ops';
import { applyStreamEdits } from './remove-text-in-rect';
import { editRemoving, type ShowEdit } from './rewrite-shows';
import { clearSideText, sideTextNotes } from './side-text';
import { toFrame, type PlacedGlyph } from './text-lines';

export { EditNotProvedError };

const MAX_CHARACTERS = 8000;

const HIDDEN_REMOVED =
  'Hidden text under these lines (left by text recognition) still said the old words, so it was removed with them.';

const idOf = (glyph: PlacedGlyph): string => `${glyph.show}:${glyph.item}:${glyph.index}`;

/**
 * Invisible text lying under the lines being re-set: a recognised-text layer
 * that still says the old words. Left behind, a search or a copy would find
 * what the attorney just took out, so it goes with the lines it shadowed.
 */
function hiddenUnder(pageText: PageText, plan: Plan): PlacedGlyph[] {
  const { angle } = plan.found;
  return pageText.glyphs.filter((glyph) => {
    if (glyph.renderMode !== 3 && glyph.renderMode !== 7) return false;
    const at = toFrame(glyph.origin, angle);
    return plan.removed.some(
      (line) =>
        at.along >= line.start - 1 &&
        at.along <= line.end + 1 &&
        at.across >= line.baseline - line.size * 0.5 &&
        at.across <= line.baseline + line.size
    );
  });
}

interface Removal {
  edits: ShowEdit[];
  /** Glyphs the edit must leave exactly alone. */
  survivors: PlacedGlyph[];
  /** Invisible glyphs taken out because they lay under the lines re-set. */
  hidden: number;
}

/** The rewrites that delete the glyphs of the lines being re-set, and the glyphs that must survive. */
function removalOf(pageText: PageText, plan: Plan): Removal {
  const hidden = hiddenUnder(pageText, plan);
  const doomed = new Set(hidden.map(idOf));
  for (const line of plan.removed) for (const glyph of line.glyphs) doomed.add(idOf(glyph));
  const edits: ShowEdit[] = [];
  pageText.scan.shows.forEach((show, index) => {
    const edit = editRemoving(show, (_glyph, item, glyph) =>
      doomed.has(`${index}:${item}:${glyph}`)
    );
    if (edit !== null) edits.push(edit);
  });
  const survivors = pageText.glyphs.filter((glyph) => !doomed.has(idOf(glyph)));
  return { edits, survivors, hidden: hidden.length };
}

function notesFor(plan: Plan): string[] {
  const extra = plan.rows.length - plan.found.lines.length;
  if (extra === 0) return [];
  const count = Math.abs(extra);
  const lines = count === 1 ? 'line' : 'lines';
  return [
    `The paragraph is now ${count} ${lines} ${extra > 0 ? 'longer' : 'shorter'} than before.`,
  ];
}

function detailOf(plan: Plan, removed: number, added: number): ReplaceTextDetail {
  const detail: ReplaceTextDetail = {
    fontMode: plan.mode,
    missingCharacters: plan.missing,
    linesBefore: plan.found.lines.length,
    linesAfter: plan.rows.length,
    overflowed: plan.rows.length > plan.found.lines.length,
    glyphsRemoved: removed,
    glyphsAdded: added,
    notes: notesFor(plan),
  };
  if (plan.choice !== null) detail.builtInFont = plan.choice;
  return detail;
}

interface Proof {
  claim: EditClaim;
  contentBefore: Uint8Array;
  /** Inline replacement strings the page must still carry: the ones away from the edit. */
  inlineLeft: number;
}

/** After saving: the page is the old page plus exactly what was drawn. */
async function prove(
  bytes: Uint8Array,
  { claim, contentBefore, inlineLeft }: Proof
): Promise<void> {
  const reloaded = await loadPdf(bytes, 'edited document');
  const pageText = await readPageText(reloaded, claim.page);
  proveSyntax(claim.page, contentBefore, pageText.joined.bytes);
  proveEdit(claim, pageText.glyphs, decoderFor(pageText.codecs));
  if (inlineReplacementCount(pageText.joined.bytes) === inlineLeft) return;
  throw new EditNotProvedError(
    `Replacement text that still says the old words is left on page ${claim.page} after the ` +
      'rewrite, so the edit was not kept.'
  );
}

function assertOptions(options: ReplaceTextOptions, pageCount: number): void {
  if (!Number.isInteger(options.page) || options.page < 1 || options.page > pageCount) {
    throw new RangeError(
      `This document has pages 1 through ${pageCount}; there is no page ${options.page}.`
    );
  }
  if (options.text.length > MAX_CHARACTERS) {
    throw new RangeError(`An edited paragraph holds at most ${MAX_CHARACTERS} characters.`);
  }
}

interface Attempt {
  result: OpResult<ReplaceTextDetail>;
  /** True when the new words went where the old ones stood in the content stream. */
  inPlace: boolean;
}

/**
 * One rewrite of the paragraph, from fresh bytes to proved bytes. `inPlace`
 * asks for the new words to go where the old ones stood; they go at the end of
 * the page when that is not safe, or not asked for.
 */
async function rewrite(
  bytes: Uint8Array,
  options: ReplaceTextOptions,
  inPlace: boolean
): Promise<Attempt> {
  const document = await loadPdf(bytes);
  const pagesIn = document.getPageCount();
  assertOptions(options, pagesIn);
  const pageText = await readPageText(document, options.page);
  const plan = await planEdit(document, pageText, options);
  const unchanged = plan.removed.length === 0 && plan.rows.every((row) => row.kept);
  if (options.dryRun === true || unchanged) {
    const result = { bytes, pagesIn, pagesOut: pagesIn, detail: detailOf(plan, 0, 0) };
    return { result, inPlace: false };
  }
  const contentBefore = pageText.joined.bytes;
  const { edits, survivors, hidden } = removalOf(pageText, plan);
  const removed = edits.reduce((total, edit) => total + edit.glyphsRemoved, 0);
  // Setting a built-in face can wrap the page's list of instructions, in place.
  privatizePageContents(pageText.page);
  const drawing = drawPlan(pageText, plan);
  const placed = inPlace && placeInStream(pageText, plan, drawing, edits);
  const words = { oldText: plan.found.block.text, newText: options.text };
  const side = clearSideText(document, pageText.page, contentBefore, edits, words);
  const rewrites = [...edits, ...side.edits];
  if (rewrites.length > 0) applyStreamEdits(pageText.page, pageText.joined, rewrites);
  if (!placed) appendToPage(pageText, drawing);
  const copies = followEdit(document, options.page, { old: words.oldText, new: words.newText });
  const detail = { ...detailOf(plan, removed, drawing.glyphs), inReadingOrder: placed, copies };
  if (hidden > 0) detail.notes.push(HIDDEN_REMOVED);
  detail.notes.push(...sideTextNotes(side.report), ...copyNotes(copies, 'edit'));
  const result = await finish(document, pagesIn, pagesIn, detail, 'edited document');
  const claim = { page: options.page, survivors, drawn: drawing.glyphs, text: drawing.text };
  await prove(result.bytes, { claim, contentBefore, inlineLeft: side.report.inlineLeft });
  return { result, inPlace: placed };
}

/**
 * Replaces one paragraph. With `dryRun` the bytes come back untouched and the
 * detail reports the plan — which font, which characters are missing, whether
 * the new text runs long — so the editor can say so before the attorney commits.
 *
 * The new words are written where the old ones stood. Should that rewrite fail
 * its own proof on some writer's unusual stream, it is thrown away and the
 * words are drawn at the end of the page instead, proved the same way.
 */
export async function replaceText(
  bytes: Uint8Array,
  options: ReplaceTextOptions
): Promise<OpResult<ReplaceTextDetail>> {
  try {
    return (await rewrite(bytes, options, true)).result;
  } catch (error) {
    if (!(error instanceof EditNotProvedError)) throw error;
    return (await rewrite(bytes, options, false)).result;
  }
}
