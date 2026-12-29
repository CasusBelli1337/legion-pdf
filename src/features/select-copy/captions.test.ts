/**
 * The standard California caption: the parties on the left, a column of ")"
 * marks or a ruled box, and the case number and title on the right. Round 1 of
 * the 2026-12-27 fix lane read two blocks only when the blank between them was
 * wide and empty, so a real caption – three cells with the ")" column, or a
 * box whose right block starts a quarter inch from the left – still copied
 * interleaved: "MARGARET OKONKWO-REYES, an Case No. 26CV-LP0412 individual,".
 */

/// <reference types="node" />
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { citeForSelection } from './cite';
import { blocksOf } from './copied-slices';
import { createSelectCopyEngine } from './engine';
import type { ClassifiedPage } from './page-classifier';
import { createPdfjsSource } from './pdfjs-source';
import { pageQuads, wholeRunPlacer } from './selection-quads';
import { smartTextFor } from './smart-text';
import type { PageSelection } from './smart-text';
import { classifyConfirmed, pleadingPage } from './synthetic-pages';
import type { Placed } from './synthetic-pages';
import { itemOf } from './synthetic-pages';
import { everyPageChecked } from './checked.testkit';

everyPageChecked();

/** Baseline of a pleading line, the way `pleadingPage` sets them. */
const lineY = (line: number): number => 720 - (line - 1) * 24;

type Cell = [line: number, text: string, x?: number];

const PARTIES: Cell[] = [
  [10, 'AIKO NAKASHIMA, an individual,', 90],
  [11, 'Plaintiff,', 150],
  [12, 'vs.', 130],
  [13, 'BRIGHTWATER ORCHARDS, LLC, a', 90],
  [14, 'California limited liability company,', 90],
  [15, 'Defendant.', 150],
];

const TITLE: Cell[] = [
  [10, 'Case No. 26CV-000777'],
  [11.5, 'PLAINTIFF’S OPPOSITION TO'],
  [12, 'DEFENDANT’S MOTION TO STRIKE'],
  [13, 'Date: March 12, 2027'],
  [13.5, 'Time: 9:00 a.m.'],
  [14, 'Dept.: 14'],
  [14.5, 'Judge: Hon. Imogen Castellanos'],
];

const PARTIES_TEXT =
  'AIKO NAKASHIMA, an individual,\n\nPlaintiff,\n\nvs.\n\n' +
  'BRIGHTWATER ORCHARDS, LLC, a California limited liability company,\n\nDefendant.';

const TITLE_TEXT =
  'Case No. 26CV-000777\n\nPLAINTIFF’S OPPOSITION TO DEFENDANT’S MOTION TO STRIKE\n\n' +
  'Date: March 12, 2027\nTime: 9:00 a.m.\nDept.: 14\nJudge: Hon. Imogen Castellanos';

interface Shape {
  /** Lines that carry a ")" between the blocks. */
  marks: readonly number[];
  /** Where the right block starts. */
  titleX: number;
  /** True: written row by row, the way tabs and typed spaces are. False: block by block. */
  byRow: boolean;
}

/** Pleading paper with margin numbers 1-28, a footer and a caption of the given shape. */
function captionPage(shape: Shape): ClassifiedPage {
  const left = PARTIES.map(([line, text, x]): Placed => ({ text, x: x ?? 90, y: lineY(line) }));
  const right = TITLE.map(([line, text]): Placed => ({ text, x: shape.titleX, y: lineY(line) }));
  const marks = shape.marks.map((line): Placed => ({ text: ')', x: 318, y: lineY(line) }));
  const all = [...left, ...marks, ...right];
  const caption = shape.byRow ? [...all].sort((a, b) => b.y - a.y || a.x - b.x) : all;
  const body: Placed[] = [
    { text: 'I. INTRODUCTION', x: 250, y: lineY(18) },
    { text: 'Defendant moves to strike the prayer for punitive damages.', x: 126, y: lineY(19) },
  ];
  const paper = pleadingPage({
    page: 1,
    printed: 1,
    lines: ['Rosalind Ferreira (SBN 999100)'],
    footer: ['PLAINTIFF NAKASHIMA’S OPPOSITION TO MOTION TO STRIKE'],
  });
  return classifyConfirmed({
    ...paper,
    items: [...paper.items, ...[...caption, ...body].map(itemOf)],
  });
}

function indexOf(page: ClassifiedPage, text: string): number {
  const index = page.positioned.findIndex((entry) => entry.item.str === text);
  if (index < 0) throw new Error(`fixture: no "${text}"`);
  return index;
}

/**
 * Every item between the first and last of the named runs in the FILE's order:
 * what the stretch between two ends of a drag holds. `only` is what the viewer
 * adds when the drag never left one block.
 */
function dragOver(
  page: ClassifiedPage,
  ends: readonly string[],
  only?: PageSelection['only']
): PageSelection {
  const indexes = ends.map((text) => indexOf(page, text));
  const [from, to] = [Math.min(...indexes), Math.max(...indexes)];
  const slices = page.positioned
    .filter((entry) => entry.itemIndex >= from && entry.itemIndex <= to)
    .map((entry) => ({ itemIndex: entry.itemIndex, from: 0, to: entry.item.str.length }));
  return only === undefined ? { page, slices } : { page, slices, only };
}

const FIRST_PARTY = 'AIKO NAKASHIMA, an individual,';
const LAST_PARTY = 'Defendant.';
const FIRST_TITLE = 'Case No. 26CV-000777';
const LAST_TITLE = 'Judge: Hon. Imogen Castellanos';
const CAPTION = [FIRST_PARTY, LAST_PARTY, FIRST_TITLE, LAST_TITLE];

const EVERY_ROW: Shape = { marks: [10, 11, 12, 13, 14, 15], titleX: 340, byRow: true };
const SOME_ROWS: Shape = { marks: [10, 13, 15], titleX: 340, byRow: false };
const RULED_BOX: Shape = { marks: [], titleX: 322, byRow: false };

const SHAPES: Array<[string, Shape]> = [
  ['a ")" on every row, written row by row', EVERY_ROW],
  ['a ")" on some rows only', SOME_ROWS],
  ['a ruled box whose right block starts close to the left', RULED_BOX],
  ['a ruled box written row by row', { ...RULED_BOX, byRow: true }],
];

describe.each(SHAPES)('a caption with %s', (_, shape) => {
  const page = captionPage(shape);
  const whole = dragOver(page, CAPTION);

  it('copies the parties, then the title, with no ")" and no line numbers', () => {
    expect(smartTextFor([whole])).toBe(`${PARTIES_TEXT}\n\n${TITLE_TEXT}`);
  });

  it('copies only the parties from a drag that stayed inside the left block', () => {
    const drag = dragOver(page, [FIRST_PARTY, LAST_PARTY], { block: 1, side: 'left' });
    expect(smartTextFor([drag])).toBe(PARTIES_TEXT);
  });

  it('copies only the title from a drag that stayed inside the right block', () => {
    const drag = dragOver(page, [FIRST_TITLE, LAST_TITLE], { block: 1, side: 'right' });
    expect(smartTextFor([drag])).toBe(TITLE_TEXT);
  });

  it('tells the viewer which runs are the parties, the title and the marks', () => {
    const tags = blocksOf(page);
    const sideOf = (text: string) => tags.get(indexOf(page, text))?.side;

    expect([sideOf(FIRST_PARTY), sideOf('vs.'), sideOf(LAST_PARTY)]).toEqual([
      'left',
      'left',
      'left',
    ]);
    expect([sideOf(FIRST_TITLE), sideOf(LAST_TITLE)]).toEqual(['right', 'right']);
    expect([...tags.values()].filter((tag) => tag.side === 'mark')).toHaveLength(
      shape.marks.length
    );
    expect(sideOf('I. INTRODUCTION')).toBeUndefined();
  });

  it('still cites page and line', () => {
    expect(citeForSelection([whole]).cite?.formatted).toBe('(1:10-15)');
    const title = dragOver(page, ['PLAINTIFF’S OPPOSITION TO', 'DEFENDANT’S MOTION TO STRIKE'], {
      block: 1,
      side: 'right',
    });
    expect(citeForSelection([title]).cite?.formatted).toBe('(1:11-12)');
  });

  it('keeps the marks out of what Highlight and Redact cover', () => {
    const quads = pageQuads(whole, wholeRunPlacer(whole));
    expect(quads.text).not.toContain(')');
    expect(quads.text).toContain('Defendant.');
  });

  it('copies the caption in place when the drag runs on into the brief', () => {
    const drag = dragOver(page, [FIRST_PARTY, 'I. INTRODUCTION']);
    expect(smartTextFor([drag])).toBe(`${PARTIES_TEXT}\n\n${TITLE_TEXT}\n\nI. INTRODUCTION`);
  });
});

describe('what a caption is not', () => {
  function copied(placed: readonly Placed[]): string {
    const paper = pleadingPage({ page: 1, printed: 1, lines: [] });
    const page = classifyConfirmed({ ...paper, items: [...paper.items, ...placed.map(itemOf)] });
    const body = page.positioned.filter((entry) => page.roles.get(entry.itemIndex) === 'body');
    return smartTextFor([
      {
        page,
        slices: body.map((entry) => ({
          itemIndex: entry.itemIndex,
          from: 0,
          to: entry.item.str.length,
        })),
      },
    ]);
  }

  it('reads a transcript across, however wide the blank after Q and A', () => {
    const rows = ['Did you inspect the ladder?', 'No.', 'Did anyone?', 'Not that I saw.'];
    const text = copied(
      rows.flatMap((words, index): Placed[] => [
        { text: index % 2 === 0 ? 'Q' : 'A', x: 100, y: lineY(index + 1) },
        { text: words, x: 150, y: lineY(index + 1) },
      ])
    );

    expect(text.replace(/\s+/g, ' ')).toBe(
      'Q Did you inspect the ladder? A No. Q Did anyone? A Not that I saw.'
    );
  });

  it('reads labels and their values across', () => {
    const text = copied([
      { text: 'Date:', x: 100, y: lineY(3) },
      { text: 'March 12, 2027', x: 160, y: lineY(3) },
      { text: 'Time:', x: 100, y: lineY(4) },
      { text: '9:00 a.m.', x: 160, y: lineY(4) },
    ]);

    expect(text.replace(/\s+/g, ' ')).toBe('Date: March 12, 2027 Time: 9:00 a.m.');
  });

  it('keeps a closing parenthesis that is part of the sentence', () => {
    const text = copied([
      { text: 'The log (Exhibit 2', x: 100, y: lineY(3) },
      { text: ')', x: 190, y: lineY(3) },
      { text: 'records the cracked rung.', x: 200, y: lineY(3) },
    ]);

    expect(text).toContain(')');
  });
});

describe('the captions of the Word export fixtures', () => {
  const ROOT = path.join(import.meta.dirname, '../../..');
  const STANDARD_FONTS = path.join(ROOT, 'node_modules/pdfjs-dist/standard_fonts/');

  async function firstPageText(name: string): Promise<string> {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const bytes = new Uint8Array(await readFile(path.join(ROOT, 'qa/fixtures/word-export', name)));
    const document = await getDocument({
      data: bytes,
      useSystemFonts: false,
      standardFontDataUrl: STANDARD_FONTS,
    }).promise;
    const content = await (await document.getPage(1)).getTextContent();
    const runs = content.items.map((item: unknown, itemIndex: number) => ({
      page: 1,
      itemIndex,
      from: 0,
      to: ((item as { str?: string }).str ?? '').length,
    }));
    return createSelectCopyEngine(createPdfjsSource(document as never, 'fixture')).smartText(runs);
  }

  it('reads the motion’s caption block by block', async () => {
    const text = await firstPageText('pleading-word.pdf');

    expect(text).toContain(
      'MARGARET OKONKWO-REYES, an individual,\n\nPlaintiff,\n\nvs.\n\n' +
        'HALVERSON DYNAMICS, INC., a Delaware corporation; and DOES 1 through 20, inclusive,\n\n' +
        "Defendants.\n\nCase No. 26CV-LP0412\n\nPLAINTIFF'S MEMORANDUM OF POINTS AND AUTHORITIES"
    );
    expect(text).toContain(
      'Date: November 14, 2026\nTime: 9:00 a.m.\nDept.: 7 (Hon. Dolores A. Marchetti)'
    );
  });

  it('reads the opposition’s boxed caption block by block', async () => {
    const text = await firstPageText('filing-mixed.pdf');

    expect(text).not.toContain('an Case No.');
    expect(text).toContain(
      'inclusive, Defendants.\n\nCase No. 26CV-LP0412\n\n' +
        "DEFENDANT HALVERSON DYNAMICS, INC.'S OPPOSITION TO PLAINTIFF'S MOTION TO COMPEL " +
        'FURTHER RESPONSES TO SPECIAL INTERROGATORIES, SET ONE\n\n' +
        'Date: November 14, 2026\nTime: 9:00 a.m.\nDept.: 7\nJudge: Hon. Dolores A. Marchetti'
    );
  });
});
