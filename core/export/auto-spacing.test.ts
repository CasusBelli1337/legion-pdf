import { describe, expect, it } from 'vitest';
import { buildDocx, documentXmlOf, pageParagraphs, sectionGeometry, settlePage } from './index';
import { page, run } from './layout-testkit';

/** A heading, then a double-spaced paragraph whose first line sits a SINGLE line under it. */
function letterPage() {
  return page([
    run('CONCLUSION', 260, 706.2, { fontKey: 'timesBold' }),
    run('For the reasons above the motion should be denied in full, and each side', 108, 684.4),
    run('should bear its own costs of the motion. Nothing in this paper refers to a', 72, 656.8),
    run('real person, company, court or case.', 72, 629.2),
    run('A line well below, to end the page.', 72, 540),
  ]);
}

describe('a paragraph typed on multiple line spacing', () => {
  it('keeps its pitch and is set with the text at the top of each line box', () => {
    const layout = letterPage();
    const geometry = sectionGeometry([layout]);
    const settled = settlePage(pageParagraphs(layout, geometry), 792 - 72);
    const body = settled.find((entry) => entry.kind === 'text' && entry.lines.length === 3);
    expect(body?.kind === 'text' && body.leadingPt).toBeCloseTo(27.6, 1);
    expect(body?.kind === 'text' && body.autoSpacing?.ascentPt).toBeCloseTo(10.69, 1);
    // The heading above it was not squeezed to make room.
    const heading = settled[0];
    expect(heading?.kind === 'text' && heading.leadingPt).toBeGreaterThan(12);
  });

  it('reaches the Word file as double spacing, not an exact pitch', async () => {
    const xml = await documentXmlOf((await buildDocx([letterPage()])).bytes);
    expect(xml).toMatch(/<w:spacing [^>]*w:line="480" w:lineRule="auto"\/>/);
  });

  it('is never used on pleading paper, whose grid is an exact pitch', () => {
    const numbers = Array.from({ length: 28 }, (_, index) =>
      run(String(index + 1), 60, 706.2 - 24 * index, { role: 'line-number' })
    );
    const layout = page([
      ...numbers,
      run('CONCLUSION', 260, 706.2, { fontKey: 'timesBold' }),
      run('For the reasons above the motion should be denied in full, and each side', 108, 688.2),
      run('should bear its own costs of the motion. Nothing in this paper refers to a', 72, 664.2),
      run('real person, company, court or case.', 72, 640.2),
    ]);
    const settled = settlePage(pageParagraphs(layout, sectionGeometry([layout])), 792 - 60);
    expect(settled.some((entry) => entry.kind === 'text' && entry.autoSpacing !== undefined)).toBe(
      false
    );
  });

  it('leaves a paragraph that has room for its exact box alone', () => {
    const layout = page([
      run('HEADING', 260, 720, { fontKey: 'timesBold' }),
      run('First line of a paragraph on an exact twenty-four point pitch, long', 108, 672),
      run('enough to run to a second line under it.', 72, 648),
    ]);
    const settled = settlePage(pageParagraphs(layout, sectionGeometry([layout])), 792 - 50);
    const body = settled.find((entry) => entry.kind === 'text' && entry.lines.length === 2);
    expect(body?.kind === 'text' && body.autoSpacing).toBeUndefined();
  });
});
