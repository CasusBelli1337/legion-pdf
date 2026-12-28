/**
 * A removal of unseen text proves itself from a fresh reading of the rewritten
 * page, never from what it meant to do: every glyph of a chosen kind is gone,
 * every other glyph – visible text above all – is still there in the same
 * number, no chosen picture is still placed off the page or unseen on it, and the page's
 * text bytes changed only inside the instructions that were rewritten.
 *
 * The expected drop is read from each edit's own bytes (the instruction it
 * replaced, less its replacement) rather than from its glyph count: a two-byte
 * face shown with an odd-length string carries a stray byte no reader draws,
 * and rewriting the instruction drops that byte too.
 */

import { countShownCharacters } from '../ocr/content-text';
import { RemovalNotProvedError } from '../edit/remove-text-in-rect';
import type { ShowEdit } from '../edit/rewrite-shows';
import { tally, type PageVerdicts, type Verdict } from './scrub-text-classify';

const ENCODER = new TextEncoder();

/** String bytes the show instructions carry: core/ocr's count, one function for both. */
const shownBytes = countShownCharacters;

const LABELS: Partial<Record<Verdict, string>> = {
  visible: 'visible text',
  hidden: 'hidden text',
  outside: 'text outside the page',
  ocr: 'text-recognition text',
};

export interface RemovalProof {
  before: PageVerdicts;
  after: PageVerdicts;
  /** The verdicts whose glyphs were meant to go. */
  removing: ReadonlySet<Verdict>;
  /** Which pictures were meant to go too: those placed off the page, those no reader shows. */
  pictures: { outside: boolean; unseen: boolean };
  /** The page's own joined stream before and after the edits. */
  content: { before: Uint8Array; after: Uint8Array };
  edits: readonly ShowEdit[];
  pageNumber: number;
  /**
   * Compare the glyphs themselves instead of counting verdicts: needed when
   * `before` carries what drawing the page found, which a fresh reading of
   * the rewritten page does not have.
   */
  byGlyph?: boolean;
}

interface Placed {
  code: number;
  x: number;
  y: number;
}

function glyphsOf(verdicts: PageVerdicts, keep: (verdict: Verdict) => boolean): Placed[] {
  return verdicts.shows.flatMap(({ show, glyphs }) =>
    show.items.flatMap((item, index) =>
      item.kind === 'glyphs'
        ? item.glyphs
            .filter((_glyph, at) => keep(glyphs[index]?.[at] ?? 'visible'))
            .map((glyph) => ({ code: glyph.code, x: glyph.origin.x, y: glyph.origin.y }))
        : []
    )
  );
}

/** A glyph that stays may move by the rounding of the number that stands in for its removed neighbours. */
const SAME_PLACE = 0.05;

/** Every glyph that was to stay is still there, in order and in place, and nothing else is. */
function keptProblems(proof: RemovalProof): string[] {
  const expected = glyphsOf(proof.before, (verdict) => !proof.removing.has(verdict));
  const found = glyphsOf(proof.after, () => true);
  if (found.length !== expected.length) {
    return [`${found.length} characters are on the page where ${expected.length} should be`];
  }
  const moved = found.findIndex((glyph, index) => {
    const was = expected[index];
    return (
      was === undefined ||
      was.code !== glyph.code ||
      Math.abs(was.x - glyph.x) > SAME_PLACE ||
      Math.abs(was.y - glyph.y) > SAME_PLACE
    );
  });
  return moved < 0 ? [] : [`character ${moved + 1} of the page is not the one that was there`];
}

function glyphProblems(proof: RemovalProof): string[] {
  const was = tally(proof.before);
  const now = tally(proof.after);
  const problems: string[] = [];
  for (const verdict of new Set([...was.keys(), ...now.keys()])) {
    const expected = proof.removing.has(verdict) ? 0 : (was.get(verdict) ?? 0);
    const found = now.get(verdict) ?? 0;
    if (found === expected) continue;
    const label = LABELS[verdict] ?? 'text that could not be checked';
    problems.push(`${label}: ${found} characters where ${expected} should be`);
  }
  return problems;
}

/** Throws, in plain English, unless the rewritten page is exactly what was promised. */
export function proveRemoved(proof: RemovalProof): void {
  const problems = proof.byGlyph === true ? keptProblems(proof) : glyphProblems(proof);
  const stillOutside = proof.pictures.outside ? proof.after.outsidePaints.length : 0;
  if (stillOutside > 0) problems.push(`${stillOutside} pictures are still placed outside the page`);
  // What drawing found unseen cannot be re-found by reading the rewritten page: the drawn proof covers it.
  const stillUnseen =
    proof.pictures.unseen && proof.byGlyph !== true ? proof.after.unseenPaints.length : 0;
  if (stillUnseen > 0)
    problems.push(`${stillUnseen} pictures nobody can see are still on the page`);
  const { before, after } = proof.content;
  const expected = proof.edits.reduce(
    (total, edit) =>
      total +
      shownBytes(before.subarray(edit.start, edit.end)) -
      shownBytes(ENCODER.encode(edit.text)),
    0
  );
  const dropped = shownBytes(before) - shownBytes(after);
  if (dropped !== expected) {
    problems.push(`the page shows ${dropped} fewer characters where ${expected} was expected`);
  }
  if (problems.length === 0) return;
  throw new RemovalNotProvedError(
    `The text nobody can see on page ${proof.pageNumber} could not be proved removed ` +
      `(${problems.join('; ')}) – refusing to report the page as cleaned.`
  );
}
