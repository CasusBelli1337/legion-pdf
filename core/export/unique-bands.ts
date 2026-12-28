/**
 * Header text that only one page carries stays in the Word file.
 *
 * A Word section has one header, built from the first page that carries it
 * (docx-section.ts): a running head repeated on every page. Header text that
 * appears on ONE later page only – a line set above the running head – was in
 * no header and in no body, so it was lost (red team round 4 found a visible
 * line missing from the .docx while the .txt kept it). Such text now goes into
 * that page's body, where it is read in place. Text that repeats from page to
 * page (numbers aside) stays the running head.
 */

import type { LayoutTextRun, PageLayout } from '@shared/types';

/**
 * Headers only: a foot is chosen per page from the clearest one and carries
 * page-number styles (i, ii, 1, 2) a plain comparison cannot match
 * (docx-footer.ts), so its own rules decide what is kept.
 */
const BANDS = ['header'] as const;

/** Page numbers and dates differ from page to page in a running head; the words do not. */
function shape(run: LayoutTextRun): string {
  return run.text.trim().replace(/\d+/g, '#').replace(/\s+/g, ' ').toLowerCase();
}

/** How many pages carry each shape of text in the band. */
function pagesPerShape(layouts: readonly PageLayout[], band: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const layout of layouts) {
    const shapes = new Set(layout.runs.filter((run) => run.role === band).map(shape));
    for (const each of shapes) counts.set(each, (counts.get(each) ?? 0) + 1);
  }
  return counts;
}

function demoted(layout: PageLayout, band: string, counts: Map<string, number>): PageLayout {
  const lone = (run: LayoutTextRun): boolean =>
    run.role === band && run.text.trim().length > 0 && (counts.get(shape(run)) ?? 0) < 2;
  if (!layout.runs.some(lone)) return layout;
  return {
    ...layout,
    runs: layout.runs.map((run) => (lone(run) ? { ...run, role: 'body' } : run)),
  };
}

/** The layouts with one-page header text moved into the body of its page. */
export function keepUniqueBandText(layouts: readonly PageLayout[]): PageLayout[] {
  let result = [...layouts];
  for (const band of BANDS) {
    const counts = pagesPerShape(result, band);
    // The first page carrying the band becomes the Word header itself.
    const source = result.findIndex((layout) => layout.runs.some((run) => run.role === band));
    result = result.map((layout, index) =>
      index === source ? layout : demoted(layout, band, counts)
    );
  }
  return result;
}
