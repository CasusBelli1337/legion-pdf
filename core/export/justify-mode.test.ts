import { describe, expect, it } from 'vitest';
import type { LayoutTextRun, PageLayout } from '@shared/types';
import { compatibilityModeOf } from './justify-mode';
import { FONTS, LETTER, run } from './layout-testkit';
import { widthInFace } from './standard-widths';

const LINE =
  'The parties met and conferred by letter and then by telephone on the dates set out below. ';

/** Sixty long runs of Times, each as wide as Word sets it times the ratio its index is given. */
function page(ratioAt: (index: number) => number): PageLayout {
  const natural = widthInFace('Times-Roman', LINE, 12) ?? 0;
  const runs: LayoutTextRun[] = Array.from({ length: 60 }, (_, index) =>
    run(LINE, 72, 720 - 10 * index, { fontKey: 'times', width: natural * ratioAt(index) })
  );
  return {
    page: 1,
    size: LETTER,
    rotation: 0,
    fonts: FONTS,
    runs,
    images: [],
    rules: [],
    printedPageNumber: null,
  };
}

describe('compatibilityModeOf', () => {
  it('keeps the current mode for a document that is not justified', () => {
    expect(compatibilityModeOf([page(() => 1)])).toBe(15);
  });

  it('takes the older mode when lines are stretched and never squeezed', () => {
    // Two lines in three stretched by 2–5%, the rest (last lines) natural.
    expect(
      compatibilityModeOf([page((index) => (index % 3 === 0 ? 1 : 1.02 + 0.001 * index))])
    ).toBe(14);
  });

  it('keeps the current mode when some lines were squeezed to take one more word', () => {
    const ratio = (index: number): number =>
      index % 10 === 0 ? 0.985 : index % 3 === 0 ? 1 : 1.02 + 0.001 * index;
    expect(compatibilityModeOf([page(ratio)])).toBe(15);
  });
});
