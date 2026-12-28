/**
 * A table of contents' page numbers are the page's text. The viewer's
 * classifier reads a stack of bare numbers as a line-number column, and the
 * lone number in the corner as the page's own number — right for a pleading's
 * margin, wrong for the column of page numbers down the right edge of a
 * contents page. Taken out of the body, they vanished from the Word file
 * without a word: every entry kept its title and lost the page it pointed to
 * (and with nothing after them, its leader dots).
 *
 * The row says which it is: a number that a row of leader dots runs up to is
 * the entry's page number, wherever it stands.
 */

import type { LayoutTextRun, PageLayout } from '@shared/types';

/** A run that ends in leader dots, or is nothing else. */
const LEADS = /\.{5,}[.\s·…]*$/;
/** The dots end this close before the number, × its size. */
const REACH = 3;
/** On one baseline, within this share of the type size. */
const SAME_LINE = 0.35;

function isNumberRole(run: LayoutTextRun): boolean {
  return run.role === 'line-number' || run.role === 'page-number';
}

/** Whether a body run's leader dots run up to `number` on its own baseline. */
function isLedTo(number: LayoutTextRun, runs: readonly LayoutTextRun[]): boolean {
  return runs.some((run) => {
    if (run.role !== 'body' || !LEADS.test(run.text)) return false;
    const gap = number.x - (run.x + run.width);
    return (
      Math.abs(run.y - number.y) <= SAME_LINE * number.sizePt &&
      gap > -number.sizePt &&
      gap <= REACH * number.sizePt
    );
  });
}

/** The pages with every number a leader runs up to given back to the body. */
export function withContentsNumbers(layouts: readonly PageLayout[]): PageLayout[] {
  return layouts.map((layout) => {
    const led = new Set(
      layout.runs.filter((run) => isNumberRole(run) && isLedTo(run, layout.runs))
    );
    if (led.size === 0) return layout;
    return {
      ...layout,
      runs: layout.runs.map((run) => (led.has(run) ? { ...run, role: 'body' as const } : run)),
    };
  });
}
