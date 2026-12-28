import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import type { TextEditBlock } from '@shared/types';
import { extractTextItems } from '@core/ocr/pdfjs-extract.testkit';
import { makeFormTextPdf, makeTextPdf, makeTrueTypePdf, type TextPageSpec } from './edit-testkit';
import { NoEditableTextError, inspectTextAt } from './inspect-text';
import { replaceText } from './replace-text';

const LIBERATION_SANS = fileURLToPath(
  new URL('../../src/public/pdfjs/standard_fonts/LiberationSans-Regular.ttf', import.meta.url)
);

/** Two paragraphs of Helvetica prose, 14pt leading, plus a pleading line number. */
const PROSE: TextPageSpec = {
  width: 400,
  height: 400,
  lines: [
    { text: 'The parties agree that the closing date is', x: 60, y: 300 },
    { text: 'March 3, 2026 unless extended in', x: 60, y: 286 },
    { text: 'extraordinary circumstances.', x: 60, y: 272 },
    { text: 'UNRELATED PARAGRAPH BELOW', x: 60, y: 230 },
    { text: '1', x: 24, y: 300 },
  ],
};

async function textOf(bytes: Uint8Array): Promise<string> {
  return (await extractTextItems(bytes, 1)).map((item) => item.str).join(' ');
}

async function inspect(bytes: Uint8Array, x: number, y: number): Promise<TextEditBlock | null> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  return inspectTextAt(document, { page: 1, at: { x, y } });
}

async function openProse(): Promise<{ bytes: Uint8Array; block: TextEditBlock }> {
  const bytes = await makeTextPdf(PROSE);
  const block = await inspect(bytes, 100, 290);
  if (block === null) throw new Error('The fixture paragraph was not found.');
  return { bytes, block };
}

describe('inspectTextAt', () => {
  it('reports the whole paragraph under a click, and how it is set', async () => {
    const { block } = await openProse();
    expect(block.text).toBe(
      'The parties agree that the closing date is March 3, 2026 unless extended in extraordinary circumstances.'
    );
    expect(block.lines).toHaveLength(3);
    expect(block.font.documentFont).toBe('Helvetica');
    expect(block.font.sizePt).toBe(12);
    expect(block.font.reusable).toBe(true);
    expect(block.leadingPt).toBeCloseTo(14, 6);
    expect(block.alignment).toBe('left');
    expect(block.angle).toBe(0);
    expect(block.lines[0]?.origin).toEqual({ x: 60, y: 300 });
  });

  it('answers null off the text, and keeps the line number out of the paragraph', async () => {
    const bytes = await makeTextPdf(PROSE);
    expect(await inspect(bytes, 200, 100)).toBeNull();
    const number = await inspect(bytes, 26, 302);
    expect(number?.text).toBe('1');
  });

  it('refuses invisible OCR text and text inside a form, in plain English', async () => {
    const scanned = await makeTextPdf({
      lines: [{ text: 'HIDDEN LAYER', x: 50, y: 200, renderMode: 3 }],
    });
    await expect(inspect(scanned, 60, 203)).rejects.toThrow(NoEditableTextError);
    await expect(inspect(scanned, 60, 203)).rejects.toThrow(/scanned picture/);
    const form = await makeFormTextPdf({ text: 'FORM TEXT', x: 0, y: 0 }, { x: 50, y: 195 });
    await expect(inspect(form, 60, 198)).rejects.toThrow(/reusable graphic/);
  });
});

describe('replaceText', () => {
  it('rewrites the paragraph in the document font and proves it on the saved bytes', async () => {
    const { bytes, block } = await openProse();
    const before = await extractTextItems(bytes, 1);
    const result = await replaceText(bytes, {
      page: 1,
      block,
      text: 'The parties agree that the closing date is April 9, 2026 and may not be extended.',
    });
    expect(result.detail.fontMode).toBe('document-font');
    expect(result.detail.missingCharacters).toEqual([]);
    expect(result.detail.linesBefore).toBe(3);
    // The first line did not change, so it was not touched: only the two below it were re-set.
    expect(result.detail.glyphsRemoved).toBe(
      'March 3, 2026 unless extended inextraordinary circumstances.'.length
    );
    const after = await textOf(result.bytes);
    expect(after).toContain('April 9, 2026');
    expect(after).not.toContain('March 3');
    expect(after).toContain('UNRELATED PARAGRAPH BELOW');
    // The paragraph below did not move.
    const unrelatedBefore = before.find((item) => item.str.includes('UNRELATED'));
    const unrelatedAfter = (await extractTextItems(result.bytes, 1)).find((item) =>
      item.str.includes('UNRELATED')
    );
    expect(unrelatedAfter?.x).toBeCloseTo(unrelatedBefore?.x ?? Number.NaN, 6);
    expect(unrelatedAfter?.y).toBeCloseTo(unrelatedBefore?.y ?? Number.NaN, 6);
    // The new first line starts where the old one did.
    const first = (await extractTextItems(result.bytes, 1)).find((item) =>
      item.str.startsWith('The parties')
    );
    expect(first?.x).toBeCloseTo(60, 3);
    expect(first?.y).toBeCloseTo(300, 3);
  });

  it('wraps the new text on the old measure and steps lines by the old leading', async () => {
    const { bytes, block } = await openProse();
    const result = await replaceText(bytes, {
      page: 1,
      block,
      text: 'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen.',
    });
    const items = (await extractTextItems(result.bytes, 1)).filter((item) => item.y > 250);
    const baselines = [...new Set(items.map((item) => Math.round(item.y * 100) / 100))].sort(
      (a, b) => b - a
    );
    expect(baselines[0]).toBeCloseTo(300, 3);
    expect(baselines[1]).toBeCloseTo(286, 3);
    expect(result.detail.linesAfter).toBe(baselines.length);
    expect(result.detail.overflowed).toBe(result.detail.linesAfter > 3);
    const rightEdge = Math.max(...items.map((item) => item.x + item.width));
    expect(rightEdge).toBeLessThanOrEqual(block.rect.x + block.rect.width + 0.5);
  });

  it('reads back exactly the edited text through the same reader afterwards', async () => {
    const { bytes, block } = await openProse();
    const result = await replaceText(bytes, { page: 1, block, text: 'Short now.' });
    const again = await inspect(result.bytes, 62, 302);
    expect(again?.text).toBe('Short now.');
    expect(result.detail.linesAfter).toBe(1);
  });

  it('deletes the paragraph when the new text is empty', async () => {
    const { bytes, block } = await openProse();
    const result = await replaceText(bytes, { page: 1, block, text: '' });
    const after = await textOf(result.bytes);
    expect(after).not.toContain('parties');
    expect(after).toContain('UNRELATED PARAGRAPH BELOW');
    expect(result.detail.glyphsAdded).toBe(0);
  });

  it('plans without changing anything on a dry run', async () => {
    const { bytes, block } = await openProse();
    const result = await replaceText(bytes, { page: 1, block, text: 'Dry.', dryRun: true });
    expect(result.bytes).toBe(bytes);
    expect(result.detail.linesAfter).toBe(1);
    expect(result.detail.fontMode).toBe('document-font');
  });

  it('refuses when the paragraph no longer reads as it did', async () => {
    const { bytes, block } = await openProse();
    const stale = { ...block, text: 'Something else entirely' };
    await expect(replaceText(bytes, { page: 1, block: stale, text: 'x' })).rejects.toThrow(
      /has changed/
    );
  });

  it('refuses a character no font can show, by name', async () => {
    const { bytes, block } = await openProse();
    await expect(replaceText(bytes, { page: 1, block, text: 'Cyrillic Ж here' })).rejects.toThrow(
      /"Ж"/
    );
  });

  it('keeps justified prose justified', async () => {
    const bytes = await makeTextPdf({
      lines: [
        { text: 'HHHH HHHH HHHH HHHH', x: 60, y: 300 },
        { text: 'HHHH HHHH HHHH HHHH', x: 60, y: 286 },
        { text: 'HH HH', x: 60, y: 272 },
      ],
    });
    const block = await inspect(bytes, 80, 290);
    expect(block?.alignment).toBe('justify');
    if (block === null) throw new Error('no block');
    const result = await replaceText(bytes, {
      page: 1,
      block,
      text: 'HHHH HHHH HHHH HHHH HHH HHHH HHHH HHHH HH',
    });
    const items = (await extractTextItems(result.bytes, 1)).filter((item) => item.y > 295);
    const right = Math.max(...items.map((item) => item.x + item.width));
    expect(right).toBeCloseTo(block.rect.x + block.rect.width, 0);
  });

  it('follows text that runs up the page', async () => {
    const bytes = await makeTextPdf({
      lines: [
        { text: 'SIDEWAYS FIRST', x: 100, y: 100, angle: 90 },
        { text: 'SIDEWAYS SECOND', x: 114, y: 100, angle: 90 },
      ],
    });
    const block = await inspect(bytes, 102, 120);
    expect(block?.text).toBe('SIDEWAYS FIRST SIDEWAYS SECOND');
    expect(block?.angle).toBeCloseTo(90, 6);
    if (block === null) throw new Error('no block');
    const result = await replaceText(bytes, { page: 1, block, text: 'TURNED AND EDITED' });
    expect(await textOf(result.bytes)).toContain('TURNED AND EDITED');
    const again = await inspect(result.bytes, 102, 120);
    expect(again?.angle).toBeCloseTo(90, 6);
  });
});

describe('replaceText with an embedded subset font (a Word-made PDF)', () => {
  const spec: TextPageSpec = {
    lines: [
      { text: 'Hello World, this is the first line of', x: 60, y: 300 },
      { text: 'a short paragraph set in Liberation.', x: 60, y: 286 },
    ],
  };

  it('stays in the document font when the subset has every glyph', async () => {
    const program = new Uint8Array(await readFile(LIBERATION_SANS));
    const bytes = await makeTrueTypePdf(spec, program);
    const block = await inspect(bytes, 80, 302);
    expect(block?.font.documentFont).toMatch(/^LiberationSans/);
    expect(block?.font.reusable).toBe(true);
    if (block === null) throw new Error('no block');
    const result = await replaceText(bytes, {
      page: 1,
      block,
      text: 'Hello World, this is the first line the parties set.',
    });
    expect(result.detail.fontMode).toBe('document-font');
    const after = await textOf(result.bytes);
    expect(after).toContain('the parties set');
    expect(after).not.toContain('Liberation');
  });

  it('falls back to the closest built-in face when a glyph is missing, and says which', async () => {
    const program = new Uint8Array(await readFile(LIBERATION_SANS));
    const bytes = await makeTrueTypePdf(spec, program);
    const block = await inspect(bytes, 80, 302);
    if (block === null) throw new Error('no block');
    const dry = await replaceText(bytes, { page: 1, block, text: 'Hello Zed', dryRun: true });
    expect(dry.detail.fontMode).toBe('built-in-font');
    expect(dry.detail.missingCharacters).toEqual(['Z']);
    expect(dry.detail.builtInFont).toEqual({ family: 'helvetica' });
    const result = await replaceText(bytes, { page: 1, block, text: 'Hello Zed' });
    expect(await textOf(result.bytes)).toContain('Hello Zed');
  });
});

/**
 * Regression: the size of a paragraph is what it is DRAWN at, not the `Tf`
 * operand. Acrobat PDFMaker (every memo saved from Word's Acrobat tab) writes
 * `1 Tf` and scales in `Tm`; printer drivers write `100 Tf` under a 0.12 `cm`.
 * Both opened the editor at the operand's size — invisible, or enormous.
 */
describe.each([
  ['the text matrix carries the size (Acrobat PDFMaker)', { matrixScale: 12 }, {}],
  ['the page transform carries the size (a printer driver)', {}, { pageScale: 0.12 }],
])('a paragraph whose size is not the Tf operand: %s', (_name, lineExtra, pageExtra) => {
  const spec: TextPageSpec = {
    ...PROSE,
    ...pageExtra,
    lines: PROSE.lines.map((line) => ({ ...line, ...lineExtra })),
  };

  it('is reported at the size on the page, as one paragraph', async () => {
    const block = await inspect(await makeTextPdf(spec), 100, 290);
    expect(block?.font.sizePt).toBeCloseTo(12, 2);
    expect(block?.leadingPt).toBeCloseTo(14, 4);
    expect(block?.lines).toHaveLength(3);
    expect(block?.text).toContain('March 3, 2026 unless extended in');
    expect(block?.lines[0]?.width).toBeGreaterThan(200);
  });

  it('is rewritten at that same size, where it was', async () => {
    const bytes = await makeTextPdf(spec);
    const block = await inspect(bytes, 100, 290);
    if (block === null) throw new Error('The fixture paragraph was not found.');
    const result = await replaceText(bytes, {
      page: 1,
      block,
      text: 'The parties agree that the closing date is April 9, 2027.',
    });
    const after = await inspect(result.bytes, 100, 299);
    const [first] = after?.lines ?? [];
    if (after === null || first === undefined) throw new Error('The edit did not read back.');
    expect(after.text.replace(/\n/g, ' ')).toBe(
      'The parties agree that the closing date is April 9, 2027.'
    );
    expect(after.font.sizePt).toBeCloseTo(12, 2);
    expect(first.origin.x).toBeCloseTo(60, 3);
    expect(first.origin.y).toBeCloseTo(300, 3);
    // An independent reader agrees: the new line is as wide as 12pt Helvetica sets it.
    const items = await extractTextItems(result.bytes, 1);
    const edited = items.find((item) => item.str.includes('April'));
    if (edited === undefined) throw new Error('pdfjs did not read the edited line.');
    const helvetica = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    expect(edited.width).toBeCloseTo(helvetica.widthOfTextAtSize(edited.str, 12), 0);
  });
});

/**
 * The editor is seeded with the paragraph as running text: where its lines end
 * is the layout's business. (It was once seeded with the lines joined by line
 * breaks, and the engine honoured every one — adding a word to a line pushed
 * its last word onto a line of its own and the paragraph grew a line per edit.)
 * A line break in what comes back is one the attorney typed.
 */
describe('a paragraph is running text, and a typed line break is a line break', () => {
  const TWO_LINES: TextPageSpec = {
    width: 400,
    height: 400,
    lines: [
      { text: 'The parties agree that the closing date is', x: 60, y: 300 },
      { text: 'March the third unless the parties agree.', x: 60, y: 286 },
    ],
  };

  it.each([
    ['a built-in face', (): Promise<Uint8Array> => makeTextPdf(TWO_LINES)],
    [
      'an embedded subset',
      async (): Promise<Uint8Array> =>
        makeTrueTypePdf(TWO_LINES, new Uint8Array(await readFile(LIBERATION_SANS))),
    ],
  ])('is seeded without line breaks and set in the document font: %s', async (_name, make) => {
    const bytes = await make();
    const block = await inspect(bytes, 100, 290);
    if (block === null) throw new Error('The fixture paragraph was not found.');
    expect(block.text).toBe(
      'The parties agree that the closing date is March the third unless the parties agree.'
    );
    const text = block.text.replace('the third', 'the end');
    const dry = await replaceText(bytes, { page: 1, block, text, dryRun: true });
    expect(dry.detail.missingCharacters).toEqual([]);
    expect(dry.detail.fontMode).toBe('document-font');
    const result = await replaceText(bytes, { page: 1, block, text });
    expect(await textOf(result.bytes)).toContain('March the end unless');
    // A shorter second line: still two lines, and the first one was never touched.
    expect(result.detail.linesAfter).toBe(2);
    expect(result.detail.glyphsRemoved).toBe('March the third unless the parties agree.'.length);
  });

  it('breaks the line where the attorney pressed Enter', async () => {
    const bytes = await makeTextPdf(TWO_LINES);
    const block = await inspect(bytes, 100, 290);
    if (block === null) throw new Error('The fixture paragraph was not found.');
    const text = block.text.replace('March the third unless', 'March the third\nunless');
    const result = await replaceText(bytes, { page: 1, block, text });
    expect(result.detail.linesAfter).toBe(3);
    const items = await extractTextItems(result.bytes, 1);
    const unless = items.find((item) => item.str.startsWith('unless'));
    expect(unless?.x).toBeCloseTo(60, 3);
    expect(unless?.y).toBeCloseTo(272, 3);
  });

  it('changes nothing when the text comes back as it went out', async () => {
    const bytes = await makeTextPdf(TWO_LINES);
    const block = await inspect(bytes, 100, 290);
    if (block === null) throw new Error('The fixture paragraph was not found.');
    const result = await replaceText(bytes, { page: 1, block, text: block.text });
    expect(result.bytes).toBe(bytes);
    expect(result.detail.glyphsRemoved).toBe(0);
  });
});

/**
 * Regression: a page's streams are cut between tokens, not between
 * instructions. Every body paragraph of an Acrobat PDFMaker memo had a `TJ`
 * whose array closed one stream and whose operator opened the next, and each
 * was refused as "split across two content streams".
 */
describe('a page cut into streams in the middle of an instruction', () => {
  it('is edited all the same, and reads back whole', async () => {
    const bytes = await makeTextPdf({ ...PROSE, splitInsideShow: true });
    const block = await inspect(bytes, 100, 290);
    if (block === null) throw new Error('The fixture paragraph was not found.');
    const result = await replaceText(bytes, {
      page: 1,
      block,
      text: 'The parties agree that the closing date is April 9, 2027.',
    });
    const after = await textOf(result.bytes);
    expect(after).toContain('April 9, 2027.');
    expect(after).not.toContain('March 3');
    expect(after).toContain('UNRELATED PARAGRAPH BELOW');
    // Every line but the untouched first one.
    expect(result.detail.glyphsRemoved).toBe(
      block.lines.slice(1).reduce((total, line) => total + line.text.length, 0)
    );
  });
});

describe('an edit that would grow into the text below', () => {
  /** Two paragraphs one line apart: there is no blank band for a fourth line. */
  const TIGHT: TextPageSpec = {
    ...PROSE,
    lines: [...PROSE.lines.slice(0, 3), { text: 'THE NEXT PARAGRAPH, RIGHT BELOW', x: 60, y: 258 }],
  };
  const LONGER =
    'The parties agree that the closing date is March 3, 2026 unless extended in ' +
    'extraordinary circumstances, and in that event by no more than thirty further days.';

  it('is refused in plain words before anything is written, dry run included', async () => {
    const bytes = await makeTextPdf(TIGHT);
    const block = await inspect(bytes, 100, 290);
    if (block === null) throw new Error('The fixture paragraph was not found.');
    for (const dryRun of [true, false]) {
      await expect(replaceText(bytes, { page: 1, block, text: LONGER, dryRun })).rejects.toThrow(
        /needs \d more lines? than the paragraph had, and there is no room.*Shorten it by about \d+ characters/
      );
    }
  });

  it('is allowed where the page has a blank band to grow into', async () => {
    const bytes = await makeTextPdf(PROSE);
    const block = await inspect(bytes, 100, 290);
    if (block === null) throw new Error('The fixture paragraph was not found.');
    const result = await replaceText(bytes, { page: 1, block, text: LONGER });
    expect(result.detail.overflowed).toBe(true);
    expect(await textOf(result.bytes)).toContain('thirty further days.');
  });
});

/**
 * Regression: in a built-in face, a word is as wide as it is DRAWN. Measuring
 * with kerning ("Yo", "W.", "AT") and drawing without it ran each such word
 * into the gap after it, and the edit failed its own read-back.
 */
describe('a built-in face sets kerned words without swallowing the space after them', () => {
  it('reads back "You asked WAVE AT" with every space', async () => {
    const program = new Uint8Array(await readFile(LIBERATION_SANS));
    const bytes = await makeTrueTypePdf(
      { width: 400, height: 400, lines: [{ text: 'hello world of text', x: 60, y: 300 }] },
      program
    );
    const block = await inspect(bytes, 80, 302);
    if (block === null) throw new Error('The fixture paragraph was not found.');
    const text = 'You asked W. AVATAR TO WAVE AT You';
    const result = await replaceText(bytes, { page: 1, block, text });
    expect(result.detail.fontMode).toBe('built-in-font');
    const after = await inspect(result.bytes, 80, 302);
    expect(after?.text.replace(/\n/g, ' ')).toBe(text);
  });
});

/**
 * A page that was run through text recognition although it had real text
 * carries every line twice: once to be seen, once invisibly on top. Editing
 * only the line that is seen left the old words in the file for any search or
 * copy to find.
 */
describe('an edit over a recognised-text layer', () => {
  it('takes the hidden copy of the old words out with the visible one', async () => {
    const bytes = await makeTextPdf({
      width: 400,
      height: 400,
      lines: [
        { text: 'The deposit was wired on March 3.', x: 60, y: 300 },
        { text: 'The deposit was wired on March 3.', x: 60, y: 300, renderMode: 3 },
        { text: 'A line that stays as it is.', x: 60, y: 250 },
        { text: 'A line that stays as it is.', x: 60, y: 250, renderMode: 3 },
      ],
    });
    const block = await inspect(bytes, 100, 303);
    if (block === null) throw new Error('The fixture paragraph was not found.');
    const result = await replaceText(bytes, {
      page: 1,
      block,
      text: 'The deposit was wired on April 9.',
    });
    const text = await textOf(result.bytes);
    expect(text).toContain('April 9.');
    expect(text).not.toContain('March 3');
    expect(result.detail.notes.join(' ')).toMatch(/Hidden text under these lines/);
    // The other line keeps both of its copies.
    expect(text.match(/A line that stays as it is\./g)).toHaveLength(2);
  });
});
