/**
 * Proving an edit on the SAVED bytes, glyph by glyph.
 *
 * The page is read again from the bytes that will be handed back, and three
 * things must hold or the edit is thrown away:
 *
 * 1. Every glyph the edit did not mean to touch is still there — same font,
 *    same code, same place. This is the promise that matters most: nothing
 *    else on the page moved, vanished, or was drawn over by a rewrite of its
 *    own operator.
 * 2. Nothing is left of the lines that were taken out, beyond what was drawn.
 *    The glyphs on the page that are not survivors are exactly as many as the
 *    edit drew, so no old word is still sitting in the content stream where a
 *    copy-paste or a search would find it.
 * 3. Those new glyphs read back as the words that were typed.
 */

import { tokenize } from './content-lexer';
import type { PlacedGlyph } from './text-lines';

/** The edit did not do what it claimed. Raised instead of returning. */
export class EditNotProvedError extends Error {
  override name = 'EditNotProvedError';
}

/** How far a glyph may drift through the rewrite's rounding and still be itself, in points. */
const DRIFT = 0.3;

export interface EditClaim {
  page: number;
  /** Glyphs the page had that the edit was to leave exactly alone. */
  survivors: readonly PlacedGlyph[];
  /** How many glyphs the edit drew. */
  drawn: number;
  /** What it drew, in drawing order. */
  text: string;
}

/** Operators an edit may write that the page did not already use. */
const OWN_OPERATORS = [
  'BT',
  'ET',
  'q',
  'Q',
  'Tc',
  'Tw',
  'Tz',
  'Ts',
  'Tr',
  'Tf',
  'Tm',
  'TJ',
  'T*',
  'rg',
];

function operatorsIn(content: Uint8Array): Set<string> {
  return new Set(
    tokenize(content)
      .filter((token) => token.kind === 'operator')
      .map((token) => token.text)
  );
}

/**
 * Throws when the rewritten stream uses an operator the page never used and the
 * edit never writes. Splicing text into a stream can glue two tokens into one
 * ("Tf" + "0" = "Tf0"); this reader would shrug that off and still find every
 * glyph, and a stricter one would drop the rest of the page.
 */
export function proveSyntax(page: number, before: Uint8Array, after: Uint8Array): void {
  const known = new Set([...operatorsIn(before), ...OWN_OPERATORS]);
  const strange = [...operatorsIn(after)].filter((operator) => !known.has(operator));
  if (strange.length === 0) return;
  throw new EditNotProvedError(
    `The rewrite of page ${page} left an instruction no PDF reader knows ("${strange[0]}"), ` +
      'so the edit was not kept.'
  );
}

const keyOf = (glyph: PlacedGlyph): string => `${glyph.fontName}|${glyph.code}`;

function squash(text: string): string {
  return text.replace(/\s+/g, '');
}

/**
 * Pairs every survivor with a glyph still on the page and returns the glyphs
 * left over — the ones the edit added. Throws when a survivor has no pair.
 */
function addedGlyphs(claim: EditClaim, after: readonly PlacedGlyph[]): PlacedGlyph[] {
  const pool = new Map<string, PlacedGlyph[]>();
  for (const glyph of after) {
    const entries = pool.get(keyOf(glyph)) ?? [];
    entries.push(glyph);
    pool.set(keyOf(glyph), entries);
  }
  const paired = new Set<PlacedGlyph>();
  for (const survivor of claim.survivors) {
    const match = (pool.get(keyOf(survivor)) ?? []).find(
      (glyph) =>
        !paired.has(glyph) &&
        Math.abs(glyph.origin.x - survivor.origin.x) <= DRIFT &&
        Math.abs(glyph.origin.y - survivor.origin.y) <= DRIFT
    );
    if (match === undefined) {
      throw new EditNotProvedError(
        `Other text on page ${claim.page} moved or changed when this paragraph was rewritten, ` +
          'so the edit was not kept.'
      );
    }
    paired.add(match);
  }
  return after.filter((glyph) => !paired.has(glyph));
}

/** Throws unless the re-read page is the old page plus exactly what the edit drew. */
export function proveEdit(
  claim: EditClaim,
  after: readonly PlacedGlyph[],
  decode: (glyph: PlacedGlyph) => string
): void {
  const added = addedGlyphs(claim, after);
  if (added.length !== claim.drawn) {
    throw new EditNotProvedError(
      `Page ${claim.page} should now carry ${claim.drawn} new characters and carries ` +
        `${added.length} – the edit is not trusted and was not kept.`
    );
  }
  const expected = squash(claim.text);
  const found = squash(added.map(decode).join(''));
  if (found !== expected) {
    throw new EditNotProvedError(
      `Page ${claim.page} does not read back the edited text after the rewrite – the edit was ` +
        `not kept. Expected "${expected.slice(0, 60)}" but the page reads "${found.slice(0, 60)}".`
    );
  }
}
