/** The hidden-text check cannot be made, while the reader that exports the words still can read them. */

import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterEach, expect, it, vi } from 'vitest';
import { docxExporter } from './docx-exporter';
import type { ExporterContext, ExportJob } from './exporter';
import { openPdfText } from './pdf-text';
import { textExporter } from './text-exporter';
import { HIDDEN_CHECK_FAILED } from './unseen-pages';

afterEach(() => vi.restoreAllMocks());

it.each([
  ['text', textExporter, 'txt'],
  ['Word', docxExporter, 'docx'],
] as const)('stops a %s export and writes nothing', async (_name, exporter, format) => {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  document.addPage([612, 792]).drawText('Violet and hidden', { x: 72, y: 700, size: 12, font });
  const bytes = await document.save();
  const written = vi.fn(async () => undefined);
  const layout = {
    page: 1,
    size: { width: 612, height: 792 },
    rotation: 0,
    fonts: {},
    runs: [],
    images: [],
    rules: [],
    printedPageNumber: null,
  };
  const context = {
    openText: openPdfText,
    requestLayout: async () => ({ requestId: '1', layout }),
    writeFile: written,
    exists: async () => false,
  } as unknown as ExporterContext;
  const job: ExportJob = {
    docId: 'violet',
    fileName: 'Violet.pdf',
    bytes,
    pages: [1],
    options: { format, outputPath: `/nowhere/Violet.${format}` },
    signal: new AbortController().signal,
    report: () => undefined,
  };
  vi.spyOn(PDFDocument, 'load').mockRejectedValue(new Error('Not a file this parser takes.'));
  await expect(exporter(job, context)).rejects.toThrow(HIDDEN_CHECK_FAILED);
  expect(written).not.toHaveBeenCalled();
});
