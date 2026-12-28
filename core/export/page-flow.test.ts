import { describe, expect, it } from 'vitest';
import type { LayoutTextRun } from '@shared/types';
import { buildDocx, documentXmlOf } from './index';
import { page, run } from './layout-testkit';

const FIRST = 716;
const PITCH = 24;
const FULL = 'x'.repeat(78); // 78 characters at six points: 72 to 540, the whole measure

function numbers(): LayoutTextRun[] {
  return Array.from({ length: 28 }, (_, index) =>
    run(String(index + 1), 50, FIRST - PITCH * index, { role: 'line-number' })
  );
}

/** A pleading page of `count` full lines; the first is indented when the page opens a paragraph. */
function sheet(index: number, count: number, opensParagraph: boolean): ReturnType<typeof page> {
  const lines = Array.from({ length: count }, (_, line) => {
    const first = line === 0 && opensParagraph;
    const text = first
      ? `Begin${index} ${FULL.slice(13)}`
      : `w${index}l${line} ${FULL.slice(8 + String(line).length)}`;
    return run(text, first ? 108 : 72, FIRST - PITCH * line, { width: first ? 432 : 468 });
  });
  return page([...numbers(), ...lines], { page: index });
}

const breaks = (xml: string): number => xml.match(/<w:pageBreakBefore\/>/g)?.length ?? 0;
const paragraphs = (xml: string): number => xml.match(/<w:p>/g)?.length ?? 0;

describe('pages that run on into each other', () => {
  it('have no page break between them, and the paragraph the page cut is one paragraph', async () => {
    const build = await buildDocx([sheet(1, 28, true), sheet(2, 28, false), sheet(3, 10, false)]);
    const xml = await documentXmlOf(build.bytes);
    expect(breaks(xml)).toBe(0);
    expect(paragraphs(xml)).toBe(1);
    expect(xml).toContain('w1l27');
    expect(xml).toContain('w3l9');
    expect(xml).toContain('<w:widowControl w:val="false"/>');
    expect(build.notes.join(' ')).toContain(
      'Text flows from page to page, as in a document typed in Word: type'
    );
  });

  it('keep the break where the page before ends short, and the receipt counts it', async () => {
    const build = await buildDocx([sheet(1, 20, true), sheet(2, 28, true), sheet(3, 5, false)]);
    const xml = await documentXmlOf(build.bytes);
    expect(breaks(xml)).toBe(1);
    expect(build.notes.join(' ')).toContain(
      'except at 1 of 2 page turns, which keep a page break because the page before ends short'
    );
    expect(build.receipt.kept.some((note) => note.startsWith('Text flows'))).toBe(true);
  });

  it('do not join a new paragraph that opens the next page', async () => {
    const xml = await documentXmlOf(
      (await buildDocx([sheet(1, 28, true), sheet(2, 12, true)])).bytes
    );
    expect(breaks(xml)).toBe(0);
    expect(paragraphs(xml)).toBe(2);
  });
});

describe('pages the source ended a line early', () => {
  it('run on when a new paragraph of two lines would have left one alone at the foot', async () => {
    // Page 1 holds 27 lines; the paragraph that opens page 2 was kept off line 28 by orphan control.
    const build = await buildDocx([sheet(1, 27, true), sheet(2, 12, true)]);
    const xml = await documentXmlOf(build.bytes);
    expect(breaks(xml)).toBe(0);
    expect(xml).toContain('<w:widowControl/>');
  });

  it('keep the break when two more lines would have fitted', async () => {
    const xml = await documentXmlOf(
      (await buildDocx([sheet(1, 26, true), sheet(2, 12, true)])).bytes
    );
    expect(breaks(xml)).toBe(1);
  });
});
