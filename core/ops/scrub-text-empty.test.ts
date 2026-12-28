import { readFile } from 'node:fs/promises';
import { PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { makeTrueTypePdf } from '../edit/edit-testkit';
import { loadPdf } from './pdf-io';
import { expectGone, expectUntouched, removeAll, scanOf } from './scrub-text-expect.testkit';
import { rawPage, type RawKit } from './scrub-text-raw.testkit';
import { unseenGlyphs } from './scrub-text-unseen';

const LIBERATION_SANS = new URL(
  '../../src/public/pdfjs/standard_fonts/LiberationSans-Regular.ttf',
  import.meta.url
);

/** A Type 3 font as `/T3`: every letter of `text` gets the drawing `letter`, a space gets `space`. */
function type3Font(kit: RawKit, text: string, letter: string, space = '600 0 d0'): void {
  const { context } = kit;
  const drawings = { letter: kit.stream(letter, {}), space: kit.stream(space, {}) };
  const codes = [...new Set(text)].map((character) => character.charCodeAt(0));
  const procs = Object.fromEntries(
    codes.map((code) => [`g${code}`, code === 32 ? drawings.space : drawings.letter])
  );
  const font = context.obj({
    Type: 'Font',
    Subtype: 'Type3',
    FontBBox: [0, 0, 600, 700],
    FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    CharProcs: procs,
    Encoding: { Type: 'Encoding', Differences: codes.flatMap((code) => [code, `g${code}`]) },
    FirstChar: 32,
    LastChar: 126,
    Widths: new Array<number>(95).fill(600),
  });
  kit.resource('Font', 'T3', context.register(font));
}

const SOLID = '600 0 0 0 600 700 d1 0 0 600 700 re f';
const BLANK = '600 0 d0';

describe('text in a font whose glyphs draw nothing – Type 3', () => {
  it('removes text whose every glyph is a drawing with no ink in it', async () => {
    const marker = 'ZQX-BLANK-GLYPHS-ASHFORD';
    const bytes = await rawPage(`BT /T3 12 Tf 72 600 Td (${marker}) Tj ET`, (kit) =>
      type3Font(kit, marker, BLANK)
    );
    await expectGone(bytes, marker);
  });

  it('leaves text alone when the glyphs do draw, blank space between the words and all', async () => {
    const marker = 'ZQX DRAWN GLYPHS ASHFORD';
    const bytes = await rawPage(`BT /T3 12 Tf 72 600 Td (${marker}) Tj ET`, (kit) =>
      type3Font(kit, marker, SOLID)
    );
    await expectUntouched(bytes, marker);
  });
});

/** A line of spaces: the one glyph this font draws as nothing. */
const BLANKS = '     ';

/**
 * A page of visible text (no space in it) in an embedded, subset TrueType
 * face, and a second line of spaces. With `relabel`, the font's `/ToUnicode`
 * map is rewritten to say the space glyph is the letter Z: the line still
 * draws nothing, and now copies out as ZZZZZ.
 */
async function blankLinePdf(relabel: boolean): Promise<Uint8Array> {
  const program = new Uint8Array(await readFile(LIBERATION_SANS));
  const lines = [
    { text: 'PerrinVale', x: 40, y: 350 },
    { text: BLANKS, x: 40, y: 300 },
  ];
  const document = await PDFDocument.load(await makeTrueTypePdf({ lines }, program));
  if (!relabel) return document.save();
  const fonts = document.getPage(0).node.Resources()?.lookup(PDFName.Font, PDFDict);
  const font = fonts?.lookup(PDFName.of('F1'), PDFDict);
  const map = font?.lookup(PDFName.of('ToUnicode'));
  if (font === undefined || !(map instanceof PDFRawStream)) {
    throw new Error('The fixture font has no map.');
  }
  const written = Buffer.from(decodePDFRawStream(map).decode()).toString('latin1');
  const cmap = written.replace('<0020>', '<005A>');
  if (cmap === written) throw new Error('The fixture map does not name the space.');
  const { context } = document;
  font.set(PDFName.of('ToUnicode'), context.register(context.stream(cmap)));
  return document.save();
}

describe('text in a font whose glyphs draw nothing – embedded TrueType', () => {
  it('removes a line of glyphs with no outline that the font says are letters', async () => {
    const bytes = await blankLinePdf(true);
    expect((await scanOf(bytes)).hiddenText).toEqual({ count: 1, pages: [1] });
    const [page] = await unseenGlyphs(await loadPdf(bytes));
    expect(page?.boxes).toHaveLength(BLANKS.length);
    const { removed, bytes: cleaned } = await removeAll(bytes);
    expect(removed).toEqual({ hiddenText: 1, outsidePage: 0, ocrText: 0 });
    const after = await scanOf(cleaned);
    expect([after.hiddenText.count, after.couldNotCheck]).toEqual([0, []]);
  });

  it('leaves the same glyphs alone when the font says they are spaces', async () => {
    const scan = await scanOf(await blankLinePdf(false));
    expect([scan.hiddenText.count, scan.couldNotCheck]).toEqual([0, []]);
  });
});
