import { describe, expect, it } from 'vitest';
import { buildDocx, documentXmlOf } from './index';
import { withContentsNumbers } from './contents-numbers';
import { page, run } from './layout-testkit';

/** A contents page whose page numbers the viewer's classifier took for a line-number column. */
function contentsPage() {
  const entry = (title: string, y: number, number: string) => [
    run(`${title} ..............................`, 140, y, { width: 430 }),
    run(number, 574, y, { role: 'line-number', width: 6 }),
  ];
  return page([
    ...entry('The First Heading of the Sample Brief', 700, '3'),
    ...entry('The Second Heading of the Sample Brief', 676, '4'),
    ...entry('The Third Heading of the Sample Brief', 652, '12'),
    run('7', 80, 640, { role: 'line-number', width: 6 }),
  ]);
}

describe('a contents page’s page numbers', () => {
  it('are given back to the body where leader dots run up to them', () => {
    const [layout] = withContentsNumbers([contentsPage()]);
    const numbers = layout!.runs.filter((entry) => /^\d+$/.test(entry.text));
    expect(numbers.map((entry) => entry.role)).toEqual(['body', 'body', 'body', 'line-number']);
  });

  it('reach the Word file at a right tab across the dots', async () => {
    const xml = await documentXmlOf((await buildDocx([contentsPage()])).bytes);
    expect(xml.match(/w:leader="dot"/g)?.length).toBeGreaterThanOrEqual(3);
    for (const number of ['3', '4', '12']) expect(xml).toContain(`>${number}</w:t>`);
  });
});
