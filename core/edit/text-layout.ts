/**
 * Laying a paragraph out again after its words have changed: where each line
 * breaks, where it starts, and how a justified line spreads its words. Pure
 * arithmetic over widths, so it is tested without a font.
 *
 * Wrapping is greedy — the same rule Word and every PDF writer use for plain
 * paragraphs — and a word wider than the whole measure is set on its own line
 * and allowed to overhang rather than being cut (the planner then refuses an
 * overhang that would print over something).
 */

import type { TextAlignment } from '@shared/types';
import { tokensOfText } from './typed-tokens';

export interface LayoutSpec {
  /** Left edge of the paragraph's body lines, along the baseline. */
  left: number;
  /** Right edge every line must stay inside. */
  right: number;
  /** How far the first line starts in from `left`; negative for a hanging indent. */
  firstIndent: number;
  alignment: TextAlignment;
  /** Baseline-to-baseline distance. */
  leading: number;
  /**
   * Where the lines the paragraph already had start, top to bottom. A re-set
   * line goes back where its line stood — a hanging indent, a list item's
   * second line — instead of where the rule above would guess.
   */
  rowLeft?: readonly number[];
}

/** One word (or the part of a hyphenated word) to be placed. */
export interface LayoutToken {
  text: string;
  width: number;
  /** Width of the space that follows it, in its own face. */
  space: number;
  /** True when it follows the token before it with no space. */
  glued: boolean;
  /** Hard line breaks before it. */
  breaks: number;
  /** A tab stop it stands at: it starts no further left than this (left-set lines only). */
  tab?: number | null;
}

export interface LaidWord {
  text: string;
  width: number;
  /** Index of the token in the list that was laid out. */
  index: number;
  /** Where the word starts along the baseline. */
  along: number;
}

export interface LaidLine {
  words: LaidWord[];
  /** Where the line starts along the baseline. */
  start: number;
  /** Extra space added at each word gap (justified lines only). */
  extraPerGap: number;
  /** Line number from the top, starting at 0. */
  row: number;
  /** True when a hard break or the end of the text follows: never justified. */
  last: boolean;
}

export type Measure = (text: string) => number;

/** Dust allowed over the measure, so a line that fitted before still fits. */
const FIT_SLACK = 0.05;

interface Row {
  indices: number[];
  last: boolean;
}

function leftOf(spec: LayoutSpec, row: number): number {
  const kept = spec.alignment === 'left' || spec.alignment === 'justify';
  const known = kept ? spec.rowLeft?.[row] : undefined;
  return known ?? spec.left + (row === 0 ? Math.max(0, spec.firstIndent) : 0);
}

/** Whether lines are set from the left edge, where a tab stop means something. */
function fromLeft(spec: LayoutSpec): boolean {
  return spec.alignment === 'left' || spec.alignment === 'justify';
}

/** Where `token` starts when it follows `before` (already ending at `pen`) on a line. */
function startAfter(
  pen: number,
  before: LayoutToken | undefined,
  token: LayoutToken,
  spec: LayoutSpec,
  extra = 0
): number {
  if (before === undefined) return pen;
  const natural = pen + (token.glued ? 0 : before.space + extra);
  return fromLeft(spec) && token.tab != null ? Math.max(natural, token.tab) : natural;
}

/** The rows being built: the ones closed so far and the one still open. */
class Rows {
  readonly closed: Row[] = [];
  open: number[] = [];

  close(last: boolean): void {
    this.closed.push({ indices: this.open, last });
    this.open = [];
  }

  /** The leading rows taken exactly as given: `counts[n]` tokens on row n. */
  takeFixed(counts: readonly number[]): number {
    let next = 0;
    for (const count of counts) {
      const indices = Array.from({ length: count }, (_, offset) => next + offset);
      this.closed.push({ indices, last: false });
      next += count;
    }
    return next;
  }

  /** The attorney's own line breaks before a token: each ends a row, a second leaves one blank. */
  hardBreaks(count: number): void {
    for (let skipped = 0; skipped < count; skipped += 1) {
      const previous = this.closed.at(-1);
      // Straight after a kept line the break is that line's own end, not a new blank line.
      if (skipped === 0 && this.open.length === 0 && previous !== undefined) previous.last = true;
      else this.close(true);
    }
  }
}

/** Breaks the tokens into rows: `fixed` rows first, exactly as given, then greedily. */
function wrap(tokens: readonly LayoutToken[], spec: LayoutSpec, fixed: readonly number[]): Row[] {
  const rows = new Rows();
  let pen = 0;
  for (let index = rows.takeFixed(fixed); index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === undefined) continue;
    rows.hardBreaks(token.breaks);
    const start = startAfter(pen, tokens[rows.open.at(-1) ?? -1], token, spec);
    if (rows.open.length > 0 && start + token.width > spec.right + FIT_SLACK) rows.close(false);
    const begins = rows.open.length === 0;
    pen = (begins ? leftOf(spec, rows.closed.length) : start) + token.width;
    rows.open.push(index);
  }
  if (rows.open.length > 0 || rows.closed.length === 0) rows.close(true);
  const final = rows.closed.at(-1);
  if (final !== undefined) final.last = true;
  return rows.closed;
}

/** A row's width as set from the left with plain spaces, and how many of its gaps may stretch. */
function measureRow(members: readonly LayoutToken[], spec: LayoutSpec, left: number) {
  let pen = left;
  let gaps = 0;
  let tabbed = false;
  members.forEach((token, position) => {
    const before = members[position - 1];
    if (before !== undefined && !token.glued) gaps += 1;
    if (before !== undefined && token.tab != null) tabbed = true;
    pen = startAfter(pen, before, token, spec) + token.width;
  });
  return { natural: pen - left, gaps, tabbed };
}

function place(
  row: Row,
  rowIndex: number,
  tokens: readonly LayoutToken[],
  spec: LayoutSpec
): LaidLine {
  const indices = row.indices.filter((index) => tokens[index] !== undefined);
  const members = indices.flatMap((index) => tokens[index] ?? []);
  const left = leftOf(spec, rowIndex);
  const { natural, gaps, tabbed } = measureRow(members, spec, left);
  const slack = Math.max(0, spec.right - left - natural);
  // A line with a tab in it is a label and its text, not prose: its gaps are not stretched.
  const justified = spec.alignment === 'justify' && !row.last && gaps > 0 && !tabbed;
  const extraPerGap = justified ? slack / gaps : 0;
  const start =
    spec.alignment === 'right'
      ? spec.right - natural
      : spec.alignment === 'center'
        ? left + slack / 2
        : left;
  let pen = start;
  const words = members.map((token, position) => {
    const along = startAfter(pen, members[position - 1], token, spec, extraPerGap);
    pen = along + token.width;
    return { text: token.text, width: token.width, index: indices[position] ?? -1, along };
  });
  return { words, start, extraPerGap, row: rowIndex, last: row.last };
}

/**
 * Every line of the new paragraph. `fixed` gives the token counts of leading
 * lines to keep exactly as they were broken: lines above the first change are
 * not re-broken just because this arithmetic and the original typesetter
 * disagree by a hair.
 */
export function layoutTokens(
  tokens: readonly LayoutToken[],
  spec: LayoutSpec,
  fixed: readonly number[] = []
): LaidLine[] {
  return wrap(tokens, spec, fixed).map((row, index) => place(row, index, tokens, spec));
}

/** Lays out plain text with one width function: every word in one face. */
export function layoutParagraph(text: string, spec: LayoutSpec, measure: Measure): LaidLine[] {
  const space = measure(' ');
  const tokens = tokensOfText(text).map((token) => ({
    ...token,
    width: measure(token.text),
    space,
  }));
  return layoutTokens(tokens, spec);
}
