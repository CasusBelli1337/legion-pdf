import { describe, expect, it } from 'vitest';
import { linesOf } from './index';
import { run } from './layout-testkit';

describe('a column the page shows more than once', () => {
  const rows = [
    [run('PROPOUNDING PARTY:', 147, 620, { width: 166 }), run('Defendant WIDGET CO.', 334, 620)],
    [run('RESPONDING PARTY:', 147, 596, { width: 150 }), run('Plaintiff SAMPLE LLC', 334, 596)],
    [run('SET NO.:', 147, 572, { width: 58 }), run('ONE', 334, 572)],
  ];

  it('is started by a value only an em and a half from its label, where the rows under it start it', () => {
    const lines = linesOf(rows.flat());
    expect(lines.map((line) => line.cells.length)).toEqual([2, 2, 2]);
    expect(lines.map((line) => line.cells[1]?.x)).toEqual([334, 334, 334]);
  });

  it('is not made of one line’s gap, nor of a word space', () => {
    expect(linesOf(rows[0]!)[0]!.cells).toHaveLength(1);
    const prose = [
      run('A sentence that ends here.', 147, 548, { width: 150 }),
      run('And goes on.', 300, 548),
    ];
    expect(linesOf([...rows.flat(), ...prose]).at(-1)!.cells).toHaveLength(1);
  });
});
