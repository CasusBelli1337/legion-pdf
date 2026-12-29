/**
 * Red team round 3, R3-H2: the text and Word exports wrote text a reader
 * cannot see – invisible text, white on white, a switched-off layer – and said
 * nothing. Now they leave it out by the rule Remove hidden information uses,
 * keep a scan's text-recognition layer (exporting it is the point), and say
 * what was left out.
 */

import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { PageLayout } from '@shared/types';
import { openPdfText } from './pdf-text';
import { leaveOutUnseen, readUnseen } from './unseen-pages';

const VISIBLE = 'Ashford deposition, page one';
const WHITE = 'ZQXWHITEONWHITEASHFORD';
const INVISIBLE = 'ZQXINVISIBLEASHFORD';
const LAYER = 'ZQXLAYEROFFASHFORD';
const OCR = 'ZQXSCANWORDSASHFORD';

async function hiddenTextPdf(): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = (await document.embedFont(StandardFonts.Helvetica)).ref;
  const { context } = document;
  const scan = context.register(
    context.stream('\x30\x60\x90\xc0', {
      Type: 'XObject',
      Subtype: 'Image',
      Width: 2,
      Height: 2,
      ColorSpace: 'DeviceGray',
      BitsPerComponent: 8,
    })
  );
  const layer = context.register(context.obj({ Type: 'OCG', Name: 'Draft notes' }));
  const content = [
    `BT /F1 12 Tf 72 700 Td (${VISIBLE}) Tj ET`,
    `1 1 1 rg BT /F1 12 Tf 72 650 Td (${WHITE}) Tj ET 0 g`,
    `BT 3 Tr /F1 12 Tf 72 600 Td (${INVISIBLE}) Tj 0 Tr ET`,
    `/OC /L1 BDC BT /F1 12 Tf 72 550 Td (${LAYER}) Tj ET EMC`,
    'q 400 0 0 60 60 380 cm /Scan Do Q',
    `BT 3 Tr /F1 12 Tf 80 400 Td (${OCR}) Tj 0 Tr ET`,
  ].join('\n');
  const page = document.addPage([612, 792]);
  page.node.set(PDFName.Contents, context.register(context.stream(content)));
  page.node.set(
    PDFName.Resources,
    context.obj({ Font: { F1: font }, XObject: { Scan: scan }, Properties: { L1: layer } })
  );
  document.catalog.set(
    PDFName.of('OCProperties'),
    context.obj({ OCGs: [layer], D: { ON: [], OFF: [layer] } })
  );
  return document.save();
}

describe('exports leave out text nobody can see', () => {
  it('the text export keeps what shows and the scan words, and says what it left out', async () => {
    const source = await openPdfText(await hiddenTextPdf());
    const text = await source.pageText(1);
    const report = source.leftOut?.();
    await source.close();
    expect(text).toContain(VISIBLE);
    expect(text).toContain(OCR);
    for (const hidden of [WHITE, INVISIBLE, LAYER]) expect(text, hidden).not.toContain(hidden);
    expect(report?.passages.get(1)).toBe(3);
  });

  it('the Word export drops the same runs from the page layout', async () => {
    const bytes = await hiddenTextPdf();
    const unseen = await readUnseen(bytes);
    const at = (text: string, y: number) => ({
      text,
      x: 72,
      y,
      width: text.length * 6,
      sizePt: 12,
      fontKey: 'F1',
      role: 'body' as const,
      eol: true,
    });
    const layout = {
      runs: [
        at(VISIBLE, 700),
        at(WHITE, 650),
        at(INVISIBLE, 600),
        at(LAYER, 550),
        { ...at(OCR, 400), x: 80 },
      ],
    } as unknown as PageLayout;
    const result = leaveOutUnseen([layout], [1], unseen);
    expect(result.layouts[0]?.runs.map((run) => run.text)).toEqual([VISIBLE, OCR]);
    expect(result.notes).toEqual(['Left out 3 passages nobody can see on page 1.']);
  });
});

// R4-H3: what the rule can only call "could not check" is exported, and named.
describe('exports name what could not be checked', () => {
  async function halfCoveredPdf(coverHeight: number): Promise<Uint8Array> {
    const document = await PDFDocument.create({ updateMetadata: false });
    const font = (await document.embedFont(StandardFonts.Helvetica)).ref;
    const { context } = document;
    const content = [
      'BT /F1 12 Tf 72 700 Td (Ashford deposition) Tj ET',
      'BT /F1 12 Tf 72 500 Td (ZQXHALFCOVEREDASHFORD) Tj ET',
      `0.5 g 72 495 80 ${coverHeight} re f`,
    ].join('\n');
    const page = document.addPage([612, 792]);
    page.node.set(PDFName.Contents, context.register(context.stream(content)));
    page.node.set(PDFName.Resources, context.obj({ Font: { F1: font } }));
    return document.save();
  }

  it.each([
    { coverHeight: 14, expected: 'ZQXHALFCOVEREDASHFORD', omitted: 0 },
    { coverHeight: 20, expected: 'ZVEREDASHFORD', omitted: 1 },
  ])(
    'keeps all doubtful letters and names them when the cover is $coverHeight pt high',
    async ({ coverHeight, expected, omitted }) => {
      const source = await openPdfText(await halfCoveredPdf(coverHeight));
      try {
        expect(await source.pageText(1)).toBe(`Ashford deposition\n${expected}`);
        const report = source.leftOut?.();
        expect(report?.inDoubt.get(1)).toBe(1);
        expect(report?.passages.get(1)).toBe(omitted);
      } finally {
        await source.close();
      }
    }
  );
});
