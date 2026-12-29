import { describe, expect, it } from 'vitest';
import type { LayoutTextRun, PageLayout } from '@shared/types';
import { spanIsUnseen } from '@shared/unseen-text';
import { inDoubtNote, leftOutNote, uncheckedNote, withoutUnseenRuns } from './unseen-text';

const HIDDEN_BOX = { x: 72, y: 597, width: 200, height: 14 };

function run(text: string, x: number, y: number): LayoutTextRun {
  return { text, x, y, width: text.length * 6, sizePt: 12, fontKey: 'F1', role: 'body', eol: true };
}

function page(runs: LayoutTextRun[]): PageLayout {
  return { runs } as unknown as PageLayout;
}

describe('lining export text up with the glyphs nobody can see', () => {
  it('leaves out a span lying on unseen glyphs, keeps one beside them', () => {
    const span = { x: 72, y: 600, width: 120, size: 12, characters: 20 };
    expect(spanIsUnseen(span, [HIDDEN_BOX])).toBe(true);
    expect(spanIsUnseen({ ...span, y: 500 }, [HIDDEN_BOX])).toBe(false);
    expect(spanIsUnseen(span, [])).toBe(false);
  });

  it('keeps a span that only touches an unseen glyph', () => {
    const span = { x: 250, y: 600, width: 120, size: 12, characters: 20 };
    expect(spanIsUnseen(span, [HIDDEN_BOX])).toBe(false);
  });

  it('measures a layout from the page corner the layout was measured from', () => {
    const layout = page([run('Perrin Vale was never here', 22, 550), run('Visible line', 22, 300)]);
    const origin = { x: 50, y: 50 };
    const result = withoutUnseenRuns(layout, [HIDDEN_BOX], origin);
    expect(result.leftOut).toBe(5);
    expect(result.layout.runs.map((kept) => kept.text)).toEqual(['Visible line']);
  });

  it('says what it left out and what it could not check, page by page', () => {
    expect(
      leftOutNote(
        new Map([
          [5, 1],
          [2, 2],
          [3, 0],
        ])
      )
    ).toBe('Left out 3 passages nobody can see on pages 2 and 5.');
    expect(leftOutNote(new Map([[4, 0]]))).toBeNull();
    expect(uncheckedNote([7])).toBe(
      'Could not check page 7 for text nobody can see – its text was exported as it is.'
    );
    expect(uncheckedNote([])).toBeNull();
  });
});

describe('text exported although it could not be checked', () => {
  it('names the pages and not a count of pieces', () => {
    const pieces = new Map([
      [42, 49],
      [33, 1],
      [7, 0],
    ]);
    expect(inDoubtNote(pieces)).toBe(
      'Could not check some text on pages 33 and 42 for whether anyone can see it – it was ' +
        'exported as it is; look at those pages before the file goes out.'
    );
    expect(inDoubtNote(new Map([[5, 2]]))).toMatch(/on page 5 .* look at that page/);
    expect(inDoubtNote(new Map([[5, 0]]))).toBeNull();
  });
});
