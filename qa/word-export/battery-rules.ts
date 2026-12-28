/// <reference types="node" />
/**
 * Two things an export can lose without a word going missing: a blank to
 * sign (a drawn rule after "By:" or over a printed name) and a row of leader
 * dots. Both are counted on the source and looked for in Word's rendering:
 * a blank is kept when a rule or a run of underscores lies where it was; a
 * leader is kept when the rendering has as many rows of dots as the source.
 */

import type { LayoutRule, LayoutTextRun, PageLayout } from '@shared/types';
import type { BboxPage } from './bbox';

export interface DrawnMarks {
  blanks: number;
  blanksKept: number;
  leaders: number;
  leadersKept: number;
}

const MIN_BLANK = 36;
const MAX_BLANK = 340;
/** A blank in the rendering may sit this far, points, from where the source drew it. */
const NEAR = 9;

function overlap(aLeft: number, aRight: number, bLeft: number, bRight: number): number {
  return Math.max(0, Math.min(aRight, bRight) - Math.max(aLeft, bLeft));
}

/** Text stands on the rule: it underlines something, or is a table's line. */
function hasTextOver(rule: LayoutRule, runs: readonly LayoutTextRun[]): boolean {
  const { x, y, width } = rule.rect;
  return runs.some(
    (run) =>
      run.text.trim().length > 0 &&
      !/^_+$/.test(run.text.trim()) &&
      run.y >= y - 1.5 &&
      run.y <= y + 0.5 * run.sizePt &&
      overlap(x, x + width, run.x, run.x + run.width) > 4
  );
}

function meetsBox(rule: LayoutRule, rules: readonly LayoutRule[]): boolean {
  const { x, y, width } = rule.rect;
  return rules.some(
    ({ rect }) =>
      rect.width <= 3 &&
      rect.height >= 8 &&
      rect.height < 400 &&
      rect.x >= x - 2 &&
      rect.x <= x + width + 2 &&
      rect.y <= y + 2 &&
      rect.y + rect.height >= y - 2
  );
}

/** Text ends where the rule begins, on its baseline: "By:" and the line to sign on. */
function followsText(rule: LayoutRule, runs: readonly LayoutTextRun[]): boolean {
  const { x, y } = rule.rect;
  return runs.some(
    (run) =>
      run.text.trim().length > 0 &&
      run.y >= y - 1.5 &&
      run.y <= y + 0.5 * run.sizePt &&
      run.x + run.width <= x + 4 &&
      run.x + run.width >= x - 3 * run.sizePt
  );
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/**
 * A name is typed right under the rule, in the body's own size: a signature
 * line. A footnote's short rule also has text under it, but smaller text.
 */
function overName(rule: LayoutRule, runs: readonly LayoutTextRun[]): boolean {
  const { x, y, width } = rule.rect;
  const body = median(runs.filter((run) => run.role === 'body').map((run) => run.sizePt));
  return runs.some(
    (run) =>
      run.text.trim().length > 0 &&
      run.sizePt >= body - 0.6 &&
      run.y < y &&
      run.y >= y - 1.5 * run.sizePt &&
      run.x >= x - 8 &&
      run.x <= x + 0.5 * width
  );
}

/**
 * The page's blanks to write on: thin level rules of a blank's length with no
 * text on them, no box's side, and either text ending where they begin or a
 * name typed under them.
 */
export function blankRulesOf(layout: PageLayout): LayoutRule[] {
  return layout.rules.filter(
    (rule) =>
      rule.rect.height <= 1.5 &&
      rule.rect.width >= MIN_BLANK &&
      rule.rect.width <= MAX_BLANK &&
      !hasTextOver(rule, layout.runs) &&
      !meetsBox(rule, layout.rules) &&
      (followsText(rule, layout.runs) || overName(rule, layout.runs))
  );
}

/** Whether the rendered page draws something to write on where the source's blank was. */
function isKept(blank: LayoutRule, rendered: PageLayout | undefined): boolean {
  if (rendered === undefined) return false;
  const { x, y, width } = blank.rect;
  const covers = (left: number, right: number, at: number): boolean =>
    Math.abs(at - y) <= NEAR && overlap(x, x + width, left, right) >= 0.6 * width;
  const ruled = rendered.rules.some(
    ({ rect }) => rect.height <= 2 && covers(rect.x, rect.x + rect.width, rect.y)
  );
  const typed = rendered.runs.some(
    (run) => /_{3,}/.test(run.text) && covers(run.x, run.x + run.width, run.y)
  );
  return ruled || typed;
}

function leaderRows(pages: readonly BboxPage[]): number {
  let rows = 0;
  for (const page of pages) {
    const baselines = new Set(
      page.words.filter((word) => /\.{5,}/.test(word.text)).map((word) => Math.round(word.yMax))
    );
    rows += baselines.size;
  }
  return rows;
}

export function drawnMarksOf(
  source: readonly PageLayout[],
  rendered: readonly (PageLayout | undefined)[],
  sourceWords: readonly BboxPage[],
  renderedWords: readonly BboxPage[]
): DrawnMarks {
  let blanks = 0;
  let blanksKept = 0;
  source.forEach((layout, index) => {
    for (const blank of blankRulesOf(layout)) {
      blanks += 1;
      if (isKept(blank, rendered[index])) blanksKept += 1;
    }
  });
  const leaders = leaderRows(sourceWords);
  return { blanks, blanksKept, leaders, leadersKept: Math.min(leaders, leaderRows(renderedWords)) };
}
