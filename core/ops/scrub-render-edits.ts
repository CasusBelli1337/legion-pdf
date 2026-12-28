/**
 * The render test's changes to a page's drawing instructions, as bytes: taking
 * chosen glyphs, pictures and shapes out (and nothing else), and the "text
 * alone" version of a page that shows what its text would look like with
 * nothing over it, nothing under it and nothing clipping it.
 */

import { tokenize, type StreamToken } from '../edit/content-lexer';
import { editRemoving } from '../edit/rewrite-shows';
import type { Atom } from './scrub-render-atoms';
import type { PageVerdicts } from './scrub-text-classify';
import type { Paint } from './scrub-text-paint';

/** A replacement of one byte range. */
export interface Cut {
  start: number;
  end: number;
  text: string;
}

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder('latin1');

/**
 * The content with every cut applied, in one pass. A cut that overlaps an
 * earlier one is dropped: the earlier one already took those bytes.
 */
export function splice(content: Uint8Array, cuts: readonly Cut[]): Uint8Array {
  const ordered = [...cuts].sort((first, second) => first.start - second.start);
  const parts: Uint8Array[] = [];
  let at = 0;
  for (const cut of ordered) {
    if (cut.start < at) continue;
    parts.push(content.subarray(at, cut.start), ENCODER.encode(cut.text));
    at = cut.end;
  }
  parts.push(content.subarray(at));
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * What stands in for a picture, a reusable graphic or a painted shape that is
 * taken out. A shape's paint becomes `n`, which ends its path unpainted and
 * still applies a clip the path was marked for; anything else becomes a space.
 */
export function paintCut(paint: Paint, content: Uint8Array): Cut {
  const text = DECODER.decode(content.subarray(paint.start, paint.end));
  const blank = paint.kind !== 'shape' || /sh\s*$/.test(text) ? ' ' : 'n';
  return { start: paint.start, end: paint.end, text: blank };
}

/** The cuts that take `removing` out of the page's drawing instructions, and nothing else. */
export function cutsRemoving(
  verdicts: PageVerdicts,
  content: Uint8Array,
  removing: readonly Atom[]
): Cut[] {
  const byShow = new Map<number, Set<string>>();
  const paints: Cut[] = [];
  for (const atom of removing) {
    if (atom.paint !== null) paints.push(paintCut(atom.paint, content));
    else {
      const keys = byShow.get(atom.show) ?? new Set<string>();
      keys.add(`${atom.item}:${atom.index}`);
      byShow.set(atom.show, keys);
    }
  }
  const text = [...byShow.entries()].flatMap(([showIndex, keys]) => {
    const show = verdicts.shows[showIndex]?.show;
    if (show === undefined) return [];
    const edit = editRemoving(show, (_glyph, item, index) => keys.has(`${item}:${index}`));
    return edit === null ? [] : [edit];
  });
  return [...text, ...paints];
}

/** Colour, transparency, render mode, clips, pictures and graphics: gone from the "text alone" page. */
const DROPPED = new Set([
  ...['g', 'G', 'rg', 'RG', 'k', 'K', 'cs', 'CS', 'sc', 'SC', 'scn', 'SCN'],
  ...['gs', 'ri', 'Tr', 'sh', 'Do', 'W', 'W*'],
]);
/** Painting a path becomes ending it unpainted. */
const PAINTING = new Set(['f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'S', 's']);

function soloCut(operands: readonly StreamToken[], operator: StreamToken): Cut | null {
  if (PAINTING.has(operator.text)) return { start: operator.start, end: operator.end, text: 'n' };
  if (!DROPPED.has(operator.text)) return null;
  return { start: operands[0]?.start ?? operator.start, end: operator.end, text: ' ' };
}

/**
 * The page's instructions with only its text left: black, filled, unclipped
 * and opaque. Where a glyph has ink in a drawing of THIS and only slivers of
 * that ink show in the real page, nobody can read it there.
 */
export function textAlone(content: Uint8Array): Uint8Array {
  const cuts: Cut[] = [];
  let operands: StreamToken[] = [];
  let inlineFrom: number | null = null;
  for (const token of tokenize(content)) {
    if (inlineFrom !== null) {
      if (token.kind === 'operator' && token.text === 'EI') {
        cuts.push({ start: inlineFrom, end: token.end, text: ' ' });
        inlineFrom = null;
      }
    } else if (token.kind !== 'operator') operands.push(token);
    else {
      if (token.text === 'BI') inlineFrom = token.start;
      const cut = soloCut(operands, token);
      if (cut !== null) cuts.push(cut);
      operands = [];
    }
  }
  return splice(content, cuts);
}
