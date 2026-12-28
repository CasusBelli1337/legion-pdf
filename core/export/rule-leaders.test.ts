import { describe, expect, it } from 'vitest';
import { buildDocx, documentXmlOf, linesOf } from './index';
import { page, run } from './layout-testkit';

const rule = (x: number, y: number, width: number) => ({ rect: { x, y, width, height: 0.5 } });

describe('a blank to sign, drawn as a rule', () => {
  it('becomes an underscore-led cell on the line it follows', () => {
    const [line] = linesOf([run('By:', 349, 605.7, { width: 17.4 })], [rule(365.8, 602.7, 213.5)]);
    expect(line!.cells).toHaveLength(2);
    expect(line!.cells[1]).toMatchObject({ leader: 'underscore', runs: [] });
    expect(line!.right).toBeCloseTo(579.3, 1);
  });

  it('may run to the page’s side rule, and is never a box’s border', () => {
    const by = run('By:', 349, 605.7, { width: 17.4 });
    const pageRule = { rect: { x: 580.4, y: 26, width: 0.5, height: 744 } };
    const boxSide = { rect: { x: 580.4, y: 560, width: 0.5, height: 60 } };
    expect(linesOf([by], [rule(365.8, 602.7, 213.5), pageRule])[0]!.cells).toHaveLength(2);
    expect(linesOf([by], [rule(365.8, 602.7, 213.5), boxSide])[0]!.cells).toHaveLength(1);
  });

  it('gets a line of its own when it stands over a printed name', () => {
    const name = run('Peregrine A. Marrowby', 288, 397, { width: 114 });
    const lines = linesOf([run('Body text above.', 72, 460), name], [rule(288, 411, 252)]);
    expect(lines).toHaveLength(3);
    expect(lines[1]!.cells.map((cell) => cell.leader)).toEqual([undefined, 'underscore']);
    expect(lines[1]!.baseline).toBeGreaterThan(lines[2]!.baseline);
    // A footnote's short rule has smaller text far to its left edge and is no blank: nothing under it at its own x.
    const note = run('1 A footnote.', 72, 90, { sizePt: 10 });
    expect(linesOf([note], [rule(300, 104, 144)])).toHaveLength(1);
  });

  it('is not made of an underline, a short tick, or a rule across the page', () => {
    const text = run('Underlined heading text', 100, 600, { width: 120 });
    expect(linesOf([text], [rule(100, 598.5, 120)])[0]!.cells).toHaveLength(1);
    expect(linesOf([text], [rule(230, 598.5, 20)])[0]!.cells).toHaveLength(1);
    expect(linesOf([run('x', 72, 600)], [rule(90, 598.5, 480)])[0]!.cells).toHaveLength(1);
  });

  it('reaches the Word file as a tab with an underscore leader', async () => {
    const layout = page(
      [
        run('Dated: October 2, 2026, at Sacramento, California, by the undersigned.', 72, 660),
        run('By:', 349, 605.7, { width: 17.4 }),
        run('Priya N. Vanterpool', 367, 592),
      ],
      { rules: [rule(365.8, 602.7, 170)] }
    );
    const xml = await documentXmlOf((await buildDocx([layout])).bytes);
    expect(xml).toMatch(/<w:tab w:val="right" w:pos="\d+" w:leader="underscore"\/>/);
    expect(xml).toMatch(/By:<\/w:t><\/w:r><w:r>(<w:rPr>.*?<\/w:rPr>)?<w:tab\/>/);
  });
});
