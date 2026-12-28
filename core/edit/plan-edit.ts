/**
 * Planning an edit before a byte is touched: finding the paragraph again,
 * matching the typed words to the words already there, laying the paragraph
 * out on its old measure, and deciding which of its lines actually change.
 * Everything here reads; replace-text.ts does the writing and prove-edit.ts the
 * proving. What cannot be done honestly is refused by plan-room.ts, in the
 * attorney's words.
 *
 * The rule that shapes the plan: a line whose words did not change is not
 * touched at all. Fixing a typo on the last line of a paragraph re-sets that
 * line and leaves the eleven above it byte for byte as the writer drew them.
 */

import type { PDFDocument } from 'pdf-lib';
import type { ReplaceTextDetail, ReplaceTextOptions, TextFontChoice } from '@shared/types';
import { findBlock, type FoundBlock, type PageText } from './inspect-text';
import { measureOf } from './measure';
import { refuseWithoutRoom } from './plan-room';
import { dressTokens, type SetToken } from './set-tokens';
import { fromFrame, toFrame, type TextLine } from './text-lines';
import { layoutTokens, type LaidLine, type LayoutSpec } from './text-layout';
import { planTokens } from './words';

export function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** A point just inside the first glyph of each of the block's lines. */
function probePointsOf(options: ReplaceTextOptions): { x: number; y: number }[] {
  const { block } = options;
  const size = block.font.sizePt || 12;
  const angle = (block.angle * Math.PI) / 180;
  if (block.lines.length === 0) return [{ x: block.rect.x, y: block.rect.y }];
  return block.lines.map((line) => {
    const at = toFrame(line.origin, angle);
    return fromFrame({ along: at.along + size * 0.3, across: at.across + size * 0.3 }, angle);
  });
}

/**
 * The same paragraph, found afresh in the bytes about to be rewritten. Which
 * lines make a paragraph depends a little on the line the walk starts from, and
 * the attorney may have clicked any of them — so every line is tried, and the
 * one that reads back the paragraph that was opened is the way in.
 */
function findAgain(pageText: PageText, options: ReplaceTextOptions): FoundBlock {
  const wanted = normalize(options.block.text);
  for (const point of probePointsOf(options)) {
    const found = findBlock(pageText, point);
    if (found !== null && normalize(found.block.text) === wanted) return found;
  }
  throw new Error(
    'The page has changed since you opened this text, so the edit was not applied. ' +
      'Click the paragraph again to reopen it.'
  );
}

function specOf(found: FoundBlock): LayoutSpec {
  return {
    ...measureOf(found.lines, found.pageLines, found.block.alignment),
    alignment: found.block.alignment,
    leading: found.block.leadingPt,
  };
}

/** For each old line, the indices of its tokens. */
function tokensByLine(found: FoundBlock): number[][] {
  const byLine: number[][] = found.lines.map(() => []);
  found.tokens.forEach((token, index) => byLine[token.line]?.push(index));
  return byLine;
}

/**
 * How many tokens each leading line keeps exactly as it was broken: the lines
 * above the first change, as long as the word that follows each is also the
 * word that followed it before (a changed word might now fit on the line above).
 */
function fixedRows(byLine: readonly number[][], tokens: readonly SetToken[]): number[] {
  const fixed: number[] = [];
  let next = 0;
  for (const members of byLine) {
    const same = (offset: number): boolean => {
      const token = tokens[next + offset];
      return token !== undefined && token.old === next + offset && token.breaks === 0;
    };
    const whole = members.length > 0 && members.every((old, offset) => old === next + offset);
    if (!whole || !members.every((_old, offset) => same(offset)) || !same(members.length)) break;
    fixed.push(members.length);
    next += members.length;
  }
  return fixed;
}

export interface PlanRow {
  line: LaidLine;
  /** Baseline across the text direction. */
  baseline: number;
  /** True when the row is an old line with the same words: it is left exactly as it is. */
  kept: boolean;
}

export interface Plan {
  found: FoundBlock;
  tokens: SetToken[];
  rows: PlanRow[];
  /** The paragraph's old lines that are taken out (their rows are re-set, or gone). */
  removed: TextLine[];
  mode: ReplaceTextDetail['fontMode'];
  missing: string[];
  choice: TextFontChoice | null;
}

function isKept(
  line: LaidLine,
  members: readonly number[] | undefined,
  tokens: readonly SetToken[],
  found: FoundBlock
): boolean {
  if (members === undefined || members.length !== line.words.length) return false;
  if (!line.words.every((word, offset) => tokens[word.index]?.old === members[offset]))
    return false;
  // A justified line that stops being (or becomes) the paragraph's last is spaced differently.
  const wasLast = line.row === found.lines.length - 1;
  return found.block.alignment !== 'justify' || wasLast === line.last;
}

function rowsOf(
  found: FoundBlock,
  laid: readonly LaidLine[],
  tokens: readonly SetToken[]
): PlanRow[] {
  const byLine = tokensByLine(found);
  const lastLine = found.lines.at(-1);
  return laid.map((line) => {
    const old = found.lines[line.row];
    const below = line.row - found.lines.length + 1;
    return {
      line,
      baseline: old?.baseline ?? (lastLine?.baseline ?? 0) - below * found.block.leadingPt,
      kept: isKept(line, byLine[line.row], tokens, found),
    };
  });
}

export async function planEdit(
  document: PDFDocument,
  pageText: PageText,
  options: ReplaceTextOptions
): Promise<Plan> {
  const found = findAgain(pageText, options);
  const dressed = await dressTokens(document, pageText, planTokens(found.tokens, options.text));
  const { tokens } = dressed;
  const spec = specOf(found);
  const laid =
    tokens.length === 0 ? [] : layoutTokens(tokens, spec, fixedRows(tokensByLine(found), tokens));
  const rows = rowsOf(found, laid, tokens);
  const plan: Plan = {
    found,
    tokens,
    rows,
    removed: found.lines.filter((_line, index) => rows[index]?.kept !== true),
    mode: tokens.some((token) => token.segments.some((segment) => segment.builtIn !== null))
      ? 'built-in-font'
      : 'document-font',
    missing: dressed.missing,
    choice: dressed.choice,
  };
  refuseWithoutRoom(pageText, plan);
  return plan;
}
