import { describe, expect, it } from 'vitest';
import { buildDocx } from './index';
import { checkLetters, missingTextNote } from './content-check';
import { page, run } from './layout-testkit';

const body = [
  run('The first paragraph of a fictional paper, long enough to count its letters.', 72, 700),
  run('A second line of it, and a word bro-', 72, 686),
  run('ken at the end of a line and healed.', 72, 672),
];

describe('whether the pages’ words reached the Word file', () => {
  it('finds every letter of an ordinary page, hyphen healed or not', async () => {
    const layout = page(body);
    const check = await checkLetters([layout], (await buildDocx([layout])).bytes);
    expect(check.total).toBeGreaterThan(100);
    expect(check.missing).toBe(0);
    expect(missingTextNote(check)).toBeNull();
  });

  it('says so, with how much, when a page’s text is not in the file', async () => {
    const built = (await buildDocx([page(body)])).bytes;
    const more = page([
      ...body,
      run('A whole paragraph that the file was never given, zebra quartz.', 72, 640),
    ]);
    const check = await checkLetters([more], built);
    expect(check.missing).toBeGreaterThan(30);
    expect(missingTextNote(check)).toMatch(/^About \d+% of the pages' text could not be found/);
  });
});
