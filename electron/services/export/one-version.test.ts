/** The real runner, exporters and store: pages reordered between the reading of page 1 and page 2. */

import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reorderPages } from '@core/ops';
import { encodeRgbPng } from '@core/redact';
import type { ExportOptions, PageLayout } from '@shared/types';
import { DocStore } from '../doc-store';
import type { ExporterContext } from './exporter';
import { ExportRunner } from './export-runner';
import {
  CHANGED_DURING_EXPORT,
  DocumentChangedError,
  fromOneVersion,
  nullUnlessChanged,
} from './one-version';

const WIDTHS = [310, 320, 330];

const sentence = (width: number): string => `The page that is ${width} wide.`;

function layoutOf(page: number, width: number): PageLayout {
  const line = { x: 40, y: 300, width: 160, sizePt: 12, fontKey: 'f1', eol: false };
  return {
    page,
    size: { width, height: 400 },
    rotation: 0,
    fonts: { f1: { name: 'Times-Roman', family: 'serif', bold: false, italic: false } },
    runs: [{ ...line, text: sentence(width), role: 'body' }],
    images: [],
    rules: [],
    printedPageNumber: null,
  };
}

/** Three pages that can be told apart by their width. */
async function setUp(onRead: (page: number, move: () => Promise<void>) => Promise<void>) {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.TimesRoman);
  for (const width of WIDTHS)
    document.addPage([width, 400]).drawText(sentence(width), { x: 40, y: 300, size: 12, font });
  const store = new DocStore({ recentFilePath: 'unused.json' });
  const { id } = await store.adopt(await document.save(), 'Violet.pdf');
  const move = async (): Promise<void> => {
    const { bytes } = await reorderPages(store.bytes(id), { order: [2, 1, 3] });
    await store.setBytes(id, bytes, undefined, undefined, [2, 1, 3]);
  };
  const widthOf = async (page: number): Promise<number> => {
    const width = (await PDFDocument.load(store.bytes(id))).getPage(page - 1).getWidth();
    await onRead(page, move);
    return width;
  };
  const written = new Map<string, Uint8Array>();
  const read: number[] = [];
  const context: ExporterContext = {
    requestRaster: async ({ page }) => {
      const width = await widthOf(page);
      read.push(width);
      const rgb = new Uint8Array(width * 3).fill(255);
      return {
        png: encodeRgbPng({ widthPx: width, heightPx: 1, rgb }),
        widthPx: width,
        heightPx: 1,
      };
    },
    requestLayout: async ({ page }) => {
      const width = await widthOf(page);
      read.push(width);
      return { requestId: 'layout', layout: layoutOf(page, width) };
    },
    recognizeText: () => Promise.reject(new Error('Not used here.')),
    adopt: () => Promise.reject(new Error('Not used here.')),
    closeDoc: () => undefined,
    toJpeg: (png) => png,
    openText: () => Promise.reject(new Error('Not used here.')),
    writeFile: async (path, bytes) => void written.set(path, bytes),
    exists: async (path) => written.has(path),
  };
  const runner = new ExportRunner({
    context,
    bytesOf: (docId) => store.bytes(docId),
    fileNameOf: () => 'Violet.pdf',
    pageCountOf: () => WIDTHS.length,
    currentVersion: (docId) => store.currentVersion(docId),
    emitProgress: () => undefined,
    sizeOf: async (path) => written.get(path)?.byteLength ?? (await stat(path)).size,
  });
  return { runner, id, written, read };
}

let folder = '';
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'librarius-one-version-'));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const asked = (format: 'docx' | 'png'): ExportOptions => ({
  format,
  pages: 'all',
  outputPath: format === 'docx' ? join(folder, 'Violet.docx') : folder,
});

describe('an export whose document changes under it', () => {
  it.each(['docx', 'png'] as const)(
    'stops a %s export instead of mixing two versions',
    async (format) => {
      let hasMoved = false;
      const { runner, id, written } = await setUp(async (page, move) => {
        if (page !== 2 || hasMoved) return;
        hasMoved = true;
        await move();
      });
      await expect(runner.run(id, asked(format))).rejects.toThrow(CHANGED_DURING_EXPORT);
      // Nothing but pages of the first version, read before the change, was written.
      expect(await readdir(folder)).toEqual([]);
      expect(written.size).toBe(format === 'png' ? 1 : 0);
    }
  );

  it.each(['docx', 'png'] as const)(
    'leaves a %s export of a document at rest as it was',
    async (format) => {
      const { runner, id, read } = await setUp(async () => undefined);
      const result = await runner.run(id, asked(format));
      expect(result.pagesExported).toBe(3);
      expect(read.slice(-3)).toEqual(WIDTHS);
    }
  );
});

it('is not taken for a page that will not answer', () => {
  expect(nullUnlessChanged(new Error('That page took too long.'))).toBeNull();
  expect(() => nullUnlessChanged(new DocumentChangedError())).toThrow(CHANGED_DURING_EXPORT);
});

it('does not keep words recognized while the document changed', async () => {
  let isCurrent = true;
  const recognizeText = async (): Promise<never> => {
    isCurrent = false;
    return { bytes: new Uint8Array([1]), pagesIn: 1, pagesOut: 1 } as never;
  };
  const context = fromOneVersion('doc', () => isCurrent, { recognizeText } as never);
  const run = context.recognizeText('doc', new Uint8Array([1]), [1], () => undefined);
  await expect(run).rejects.toThrow(CHANGED_DURING_EXPORT);
});
