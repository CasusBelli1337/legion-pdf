import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { PDFDocument, PDFDict, PDFName, StandardFonts, degrees } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { buildDocx, documentXmlOf } from '@core/export';
import type { PageLayout } from '@shared/types';
import { docxExporter } from './docx-exporter';
import type { ExporterContext, ExportJob } from './exporter';
import { openPdfText } from './pdf-text';
import { textExporter } from './text-exporter';

const PREFIX = 'Public prefix longer';
const SUFFIX = 'visible neighbour stays';
const SECRET = 'SECRET';

interface Sample {
  name: string;
  line: string;
  visible: string;
  excluded: string;
  unicode?: string;
  unmapped?: boolean;
  rotation?: number;
}

const samples: Sample[] = [
  { name: 'end', line: `(${PREFIX} ) Tj 3 Tr (${SECRET}) Tj`, visible: PREFIX, excluded: SECRET },
  {
    name: 'start',
    line: `3 Tr (${SECRET}) Tj 0 Tr ( ${SUFFIX}) Tj`,
    visible: SUFFIX,
    excluded: SECRET,
  },
  {
    name: 'middle',
    line: `(${PREFIX} ) Tj 3 Tr (${SECRET}) Tj 0 Tr ( ${SUFFIX}) Tj`,
    visible: `${PREFIX} ${SUFFIX}`,
    excluded: SECRET,
  },
  {
    name: 'inside a word',
    line: '(pre) Tj 3 Tr (SECRET) Tj 0 Tr (fix remains) Tj',
    visible: 'prefix remains',
    excluded: SECRET,
  },
  {
    name: 'ligature',
    line: `(${PREFIX} ) Tj 3 Tr (Z) Tj 0 Tr ( ${SUFFIX}) Tj`,
    visible: `${PREFIX} ${SUFFIX}`,
    excluded: 'ffi',
    unicode: '<5A> <FB03>',
  },
  {
    name: 'a word whose glyph cannot be tied',
    line: `(${PREFIX} se) Tj 3 Tr (Z) Tj 0 Tr (cret ${SUFFIX}) Tj`,
    visible: `${PREFIX} ${SUFFIX}`,
    excluded: 'seАcret',
    unmapped: true,
  },
  {
    name: 'wide spacing',
    line: `1 Tc (${PREFIX} ) Tj 3 Tr (iii) Tj 0 Tr ( ${SUFFIX}) Tj`,
    visible: `${PREFIX} ${SUFFIX}`,
    excluded: 'iii',
  },
  {
    name: 'turned and cropped',
    line: `(${PREFIX} ) Tj 3 Tr (${SECRET}) Tj`,
    visible: PREFIX,
    excluded: SECRET,
    rotation: 90,
  },
  {
    name: 'right to left',
    line: '(AAAA AAAA ) Tj 3 Tr (BBB) Tj 0 Tr ( CCCC CCCC) Tj',
    visible: 'גגגג גגגג אאאא אאאא',
    excluded: 'בבב',
    unicode: '<41> <05D0>\n<42> <05D1>\n<43> <05D2>',
  },
  {
    name: 'right to left around a number',
    line: '(AAAA AAAA 123 ) Tj 3 Tr (BBB) Tj 0 Tr ( CCCC CCCC) Tj',
    visible: 'גגגג גגגג 123 אאאא אאאא',
    excluded: 'בבב',
    unicode: '<41> <05D0>\n<42> <05D1>\n<43> <05D2>',
  },
  {
    name: 'white on white',
    line: `[(${PREFIX}) -300] TJ 1 g (${SECRET}) Tj 0 g ( ${SUFFIX}) Tj`,
    visible: `${PREFIX} ${SUFFIX}`,
    excluded: SECRET,
  },
  {
    name: 'white on white at the start',
    line: `1 g (${SECRET} ) Tj 0 g (${SUFFIX}) Tj`,
    visible: SUFFIX,
    excluded: SECRET,
  },
];

function cmap(mappings: string): string {
  return [
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
    '/CMapName /ExportFixture def /CMapType 2 def',
    '1 begincodespacerange <00> <FF> endcodespacerange',
    `${mappings.split('\n').length} beginbfchar`,
    mappings,
    'endbfchar endcmap CMapName currentdict /CMap defineresource pop end end',
  ].join('\n');
}

async function pdfOf(line: string, sample?: Sample): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  await doc.flush();
  const { context } = doc;
  const { rotation = 0, unicode, unmapped } = sample ?? {};
  const dictionary = context.lookup(font.ref, PDFDict);
  if (unicode !== undefined) {
    dictionary.set(PDFName.of('ToUnicode'), context.register(context.flateStream(cmap(unicode))));
  }
  if (unmapped === true) {
    dictionary.set(
      PDFName.of('Encoding'),
      context.obj({
        Type: 'Encoding',
        BaseEncoding: 'WinAnsiEncoding',
        Differences: [90, PDFName.of('afii10017')],
      })
    );
    dictionary.set(PDFName.of('FirstChar'), context.obj(32));
    dictionary.set(PDFName.of('LastChar'), context.obj(126));
    dictionary.set(
      PDFName.of('Widths'),
      context.obj(
        Array.from({ length: 95 }, (_value, offset) =>
          font.widthOfTextAtSize(String.fromCharCode(32 + offset), 1000)
        )
      )
    );
  }
  const page = doc.addPage([612, 792]);
  page.setRotation(degrees(rotation));
  if (rotation !== 0) page.setCropBox(30, 50, 552, 692);
  page.node.set(PDFName.Resources, context.obj({ Font: { F1: font.ref } }));
  page.node.set(
    PDFName.Contents,
    context.register(
      context.flateStream(
        `BT /F1 12 Tf 72 650 Td ${line} 0 Tr ET\nBT /F1 12 Tf 72 620 Td (Fictional second line.) Tj ET`
      )
    )
  );
  return doc.save();
}

async function layoutsOf(bytes: Uint8Array): Promise<PageLayout[]> {
  const path = '@renderer/lib/layout/node-pipeline.testkit';
  const renderer = (await import(path)) as { layoutsOf(bytes: Uint8Array): Promise<PageLayout[]> };
  return renderer.layoutsOf(bytes);
}

async function exportBoth(bytes: Uint8Array, layouts: PageLayout[]) {
  const folder = await mkdtemp(join(import.meta.dirname, '.mixed-export-'));
  const txtPath = join(folder, 'result.txt');
  const docxPath = join(folder, 'result.docx');
  const job: ExportJob = {
    docId: 'fixture',
    fileName: 'Fixture.pdf',
    bytes,
    pages: [1],
    options: { format: 'txt', outputPath: txtPath },
    signal: new AbortController().signal,
    report: vi.fn(),
  };
  const unexpected = (): never => {
    throw new Error('The typed fixture should never be rasterized or recognized.');
  };
  const context: ExporterContext = {
    requestLayout: async ({ page }) => ({ requestId: 'layout', layout: layouts[page - 1] ?? null }),
    recognizeText: unexpected,
    adopt: unexpected,
    closeDoc: unexpected,
    toJpeg: unexpected,
    requestRaster: unexpected,
    openText: openPdfText,
    writeFile: async (path, data) => {
      expect(path).toBe(txtPath);
      txt = data;
    },
    exists: unexpected,
  };
  let txt: Uint8Array | undefined;
  try {
    const textResult = await textExporter(job, context);
    const wordResult = await docxExporter(
      { ...job, options: { format: 'docx', outputPath: docxPath } },
      context
    );
    if (txt === undefined) throw new Error('Text export produced no file.');
    return { textResult, wordResult, txt, docx: new Uint8Array(await readFile(docxPath)) };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function wordTextOf(xml: string): string {
  return [...xml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)]
    .map((paragraph) =>
      [...paragraph[0].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)]
        .map((match) => match[1])
        .join('')
    )
    .join('\n');
}

describe('hidden glyphs in mixed export runs', () => {
  it.each(samples)(
    'writes the visible text in both formats when the hidden text is $name',
    async (sample) => {
      const bytes = await pdfOf(sample.line, sample);
      const layouts = await layoutsOf(bytes);
      const line = layouts[0]?.runs.find((run) =>
        run.text.replaceAll(' ', '').includes(sample.excluded)
      );
      expect(
        line?.text.length ?? 0,
        'the hidden letters must share a run with public letters'
      ).toBeGreaterThan(sample.excluded.length);
      const { textResult, wordResult, txt, docx } = await exportBoth(bytes, layouts);
      const text = new TextDecoder().decode(txt);
      const xml = await documentXmlOf(docx);
      if (sample.name.startsWith('white on white'))
        expect.soft(xml).not.toContain('w:val="FFFFFF"');
      const compact = (value: string) => value.replace(/\s+/g, ' ').trim();
      expect
        .soft(compact(text))
        .toBe(compact(`----- Page 1 ----- ${sample.visible} Fictional second line.`));
      expect.soft(compact(wordTextOf(xml))).toBe(`${sample.visible} Fictional second line.`);
      for (const result of [textResult, wordResult]) {
        expect.soft(result.notes).toContain('Left out 1 passage nobody can see on page 1.');
      }
    }
  );

  // A real page: a covered picture-letter just above a line with zero-width spaces in it. No
  // letter of that line is hidden, and the whole of it was left out.
  it.each([
    { name: 'beside its own zero-width space', secret: '' },
    {
      name: 'with a hidden word further along the same line',
      secret: ` ( ) Tj 3 Tr (${SECRET}) Tj`,
    },
  ])('keeps the letters of a line under a hidden one, $name', async ({ secret }) => {
    const line = `(${PREFIX} Z${SUFFIX}) Tj${secret} 0 Tr 0 8 Td 3 Tr (HIDDEN) Tj 0 -8 Td 0 Tr`;
    const bytes = await pdfOf(line, {
      name: '',
      line,
      visible: '',
      excluded: '',
      unicode: '<5A> <200B>',
    });
    const { txt } = await exportBoth(bytes, await layoutsOf(bytes));
    const text = new TextDecoder().decode(txt).replace(/\p{Cf}/gu, '');
    expect(text).toContain(`${PREFIX} ${SUFFIX}`);
    expect(text).not.toContain('HIDDEN');
    expect(text).not.toContain(SECRET);
  });

  // A hidden word on a slanted line (imitation italics) went out whole: "up" was taken to be
  // square to the baseline, so the word seemed to stand far above its own line.
  it.each([
    ['slanted right', '1 0 0.3 1'],
    ['slanted left', '1 0 -0.2 1'],
    ['squeezed', '0.6 0 0 1'],
    ['turned', '0.8 0.6 -0.6 0.8'],
    ['turned and slanted', '0.8 0.6 -0.3 0.9'],
    ['upside down', '-1 0 0 -1'],
    ['mirrored', '-1 0 0 1'],
    ['mirrored top to bottom', '1 0 0.1 -1'],
  ])('leaves a hidden word out of a line that is %s', async (_name, matrix) => {
    const at = `${matrix} 300 420 Tm`;
    const hidden = `${at} (${PREFIX} ) Tj 3 Tr (${SECRET}) Tj 0 Tr ( ${SUFFIX}) Tj`;
    const bytes = await pdfOf(hidden);
    const { txt, docx, textResult } = await exportBoth(bytes, await layoutsOf(bytes));
    const text = new TextDecoder().decode(txt);
    expect(text).not.toContain(SECRET);
    expect(text.replace(/\s+/g, ' ')).toContain(PREFIX);
    expect(text.replace(/\s+/g, ' ')).toContain(SUFFIX);
    expect(textResult.notes.join(' ')).toContain('Left out 1 passage nobody can see');
    expect(wordTextOf(await documentXmlOf(docx))).not.toContain(SECRET);

    const visible = await pdfOf(`${at} (${PREFIX} ${SUFFIX}) Tj`);
    const whole = await exportBoth(visible, await layoutsOf(visible));
    expect(new TextDecoder().decode(whole.txt)).toContain(`${PREFIX} ${SUFFIX}`);
    expect(whole.textResult.notes).toEqual([]);
  });

  it('keeps a fully visible page byte for byte in both formats', async () => {
    const bytes = await pdfOf(`(${PREFIX} ${SUFFIX}) Tj`);
    const layouts = await layoutsOf(bytes);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const baseline = await buildDocx(layouts, { title: 'Fixture', scanPictures: 'omit' });
      const { txt, docx, textResult, wordResult } = await exportBoth(bytes, layouts);
      expect(txt).toEqual(
        new TextEncoder().encode(
          `----- Page 1 -----\n\n${PREFIX} ${SUFFIX}\nFictional second line.\n`
        )
      );
      expect(docx).toEqual(baseline.bytes);
      expect(textResult.notes).toEqual([]);
      expect(wordResult.notes).toEqual(baseline.notes);
    } finally {
      vi.useRealTimers();
    }
  });
});
