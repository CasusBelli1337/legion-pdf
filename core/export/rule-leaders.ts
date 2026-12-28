/**
 * A line to sign on. Word draws "By: ______________" as a tab with an
 * underline (or as a border), and the PDF keeps only the ink: a thin level
 * rule beginning where the text stops, with no text over it. underline.ts
 * reads a rule under text as that text's underline; a rule with nothing over
 * it used to be dropped, and a signature block came out with nowhere to sign.
 *
 * Such a rule becomes the thing it was typed as: a tab with an underscore
 * leader, reaching exactly as far as the rule did. The cell it adds is empty
 * (a blank to write on), so the line is set with tab stops like any other
 * line of columns.
 */

import type { LayoutRule } from '@shared/types';
import type { Cell, Line } from './model';

/** Shorter than this, points, is an underline's fragment or a tick, not a blank to sign. */
const MIN_BLANK = 36;
/** Longer than this is a rule across the page (a footer's, a caption's), not a blank. */
const MAX_BLANK = 340;
/** A blank's rule is this thin at most, points. */
const MAX_THICKNESS = 1.5;
/** The rule starts within this many points of where the text stopped (or after it). */
const JOIN = 4;

/** The rule sits on the line's baseline: from a third of the type size under it to a point over it. */
function onBaseline(rule: LayoutRule, line: Line): boolean {
  const y = rule.rect.y + rule.rect.height / 2;
  return y <= line.baseline + 1 && y >= line.baseline - 0.35 * line.sizePt;
}

/** No text of the line stands over the rule: it is a blank, not an underline. */
function isBlank(rule: LayoutRule, line: Line): boolean {
  const { x, width } = rule.rect;
  return !line.cells.some(
    (cell) => cell.runs.length > 0 && cell.right > x + JOIN && cell.x < x + width - JOIN
  );
}

/** An upright rule at least this tall, points, is the page's own (pleading paper's side rules), not a box's. */
const PAGE_RULE = 400;
/** Rules this close, points, meet. */
const MEETS = 2;

/** An upright rule of a box or a table: thin, taller than a tick, shorter than the page's side rules. */
function isBoxSide(rule: LayoutRule): boolean {
  return rule.rect.width <= 3 && rule.rect.height >= 8 && rule.rect.height < PAGE_RULE;
}

function meets(a: LayoutRule, b: LayoutRule): boolean {
  return (
    a.rect.x - MEETS <= b.rect.x + b.rect.width &&
    b.rect.x - MEETS <= a.rect.x + a.rect.width &&
    a.rect.y - MEETS <= b.rect.y + b.rect.height &&
    b.rect.y - MEETS <= a.rect.y + a.rect.height
  );
}

/**
 * Thin, level, the length of a blank, and no side of a box: a signature line
 * often runs to the rule down the page's right edge, which is no box.
 */
function isBlankRule(rule: LayoutRule, sides: readonly LayoutRule[]): boolean {
  const { width, height } = rule.rect;
  if (height > MAX_THICKNESS || width < MIN_BLANK || width > MAX_BLANK) return false;
  return !sides.some((side) => meets(rule, side));
}

/** The cell a blank's rule stands for: empty, reached across an underscore leader. */
function blankCell(rule: LayoutRule): Cell {
  return { x: rule.rect.x, right: rule.rect.x + rule.rect.width, runs: [], leader: 'underscore' };
}

function withBlanks(line: Line, rules: readonly LayoutRule[]): Line {
  const blanks = rules
    .filter((rule) => onBaseline(rule, line) && isBlank(rule, line))
    .map(blankCell);
  if (blanks.length === 0) return line;
  const cells = [...line.cells, ...blanks].sort((a, b) => a.x - b.x);
  return {
    ...line,
    cells,
    x: Math.min(line.x, ...blanks.map((cell) => cell.x)),
    right: Math.max(line.right, ...blanks.map((cell) => cell.right)),
  };
}

/** A footnote opens with its raised number: the short rule over it is the notes' separator, not a blank. */
function opensFootnote(line: Line): boolean {
  const first = line.cells[0]?.runs[0];
  return first === undefined || first.superscript === true || /^\s*\d/.test(first.text);
}

/** A name typed this close under a rule (× its size) and near its left end is signed on that rule. */
const NAME_UNDER = 1.6;
const NAME_LEFT = 8;

/**
 * A rule with no text beside it and a name typed right under it: the line a
 * declarant signs on. It becomes a line of its own — nothing but the blank —
 * just above the name, where it was drawn.
 */
function blankLineOver(rule: LayoutRule, lines: readonly Line[]): Line | null {
  const { x, y, width } = rule.rect;
  const name = lines.find(
    (line) =>
      line.baseline < y &&
      line.baseline >= y - NAME_UNDER * line.sizePt &&
      line.x >= x - NAME_LEFT &&
      line.x <= x + 0.5 * width &&
      line.right <= x + width + NAME_LEFT &&
      !opensFootnote(line)
  );
  if (name === undefined) return null;
  return {
    cells: [{ x, right: x, runs: [] }, blankCell(rule)],
    baseline: y + 1,
    x,
    right: x + width,
    sizePt: name.sizePt,
    blockId: null,
  };
}

function isBeside(rule: LayoutRule, lines: readonly Line[]): boolean {
  return lines.some((line) => onBaseline(rule, line));
}

/**
 * The lines with every blank-to-sign put back as an underscore-led cell: on
 * the line whose text it follows, or on a line of its own over a name.
 */
export function withRuleLeaders(lines: readonly Line[], rules: readonly LayoutRule[]): Line[] {
  const sides = rules.filter(isBoxSide);
  const blanks = rules.filter((rule) => isBlankRule(rule, sides));
  if (blanks.length === 0) return [...lines];
  const alone = blanks
    .filter((rule) => !isBeside(rule, lines))
    .flatMap((rule) => blankLineOver(rule, lines) ?? []);
  const beside = lines.map((line) => withBlanks(line, blanks));
  return alone.length === 0
    ? beside
    : [...beside, ...alone].sort((a, b) => b.baseline - a.baseline);
}
