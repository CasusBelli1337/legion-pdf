/**
 * pdfjs in the MAIN process, for the plain-text export only.
 *
 * Reading a text layer needs no canvas, so unlike rasterization this does not
 * have to round-trip to the renderer — the legacy Node build of the same engine
 * the viewer uses reads it here. One engine, one answer: what the export writes
 * is exactly what the attorney can select on screen.
 *
 * pdfjs is reached through a hand-written minimal interface so the main-process
 * tsconfig never has to take on DOM types.
 */

import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { itemSpan, spanTouches } from '@shared/unseen-text';
import type { PdfRect } from '@shared/types';
import { exportTextFilter } from '@core/export/export-glyphs';
import type { TextSource } from './exporter';
import { readUnseen } from './unseen-pages';
import { countOf } from '@shared/plural';

interface PdfJsTextItem {
  str?: string;
  /** pdfjs marks the item that ends a line; that is the only newline we trust. */
  hasEOL?: boolean;
  /** Where the item sits, PDF user space: [a, b, c, d, x, y]. */
  transform?: number[];
  width?: number;
  height?: number;
}

interface PdfJsPage {
  getTextContent(): Promise<{ items: PdfJsTextItem[] }>;
}

interface PdfJsDocument {
  numPages: number;
  getPage(page: number): Promise<PdfJsPage>;
}

interface PdfJsLoadingTask {
  promise: Promise<PdfJsDocument>;
  destroy(): Promise<void>;
}

interface PdfJsParameters {
  data: Uint8Array;
  isEvalSupported: boolean;
  standardFontDataUrl?: string;
}

interface PdfJsModule {
  getDocument(parameters: PdfJsParameters): PdfJsLoadingTask;
}

const resolver = createRequire(import.meta.url);

/**
 * The base-14 font metrics pdfjs needs for documents that embed nothing. Absent
 * in some packaged layouts, and extraction still works without them, so this
 * answers undefined rather than failing the export.
 */
/**
 * pdfjs refuses a font folder that does not end in a forward slash, whatever the system's own
 * separator is. Ending it with Windows' backslash made every plain-text export fail there
 * ("Invalid factory url ... must include trailing slash") up to 0.10.2.
 */
export function fontFolderUrl(directory: string): string {
  return directory.endsWith('/') ? directory : `${directory}/`;
}

function standardFontsPath(): string | undefined {
  try {
    const directory = join(dirname(resolver.resolve('pdfjs-dist/package.json')), 'standard_fonts');
    return existsSync(directory) ? fontFolderUrl(directory) : undefined;
  } catch {
    return undefined;
  }
}

function joinItems(items: readonly PdfJsTextItem[]): string {
  return items.map((item) => (item.str ?? '') + (item.hasEOL === true ? '\n' : '')).join('');
}

function placedItem(item: PdfJsTextItem) {
  return {
    str: item.str ?? '',
    transform: item.transform ?? [],
    width: item.width ?? 0,
    height: item.height ?? 0,
  };
}

/**
 * A left-out item keeps its line ending, so the lines around it do not run together.
 */
function seenItems(
  items: readonly PdfJsTextItem[],
  unseen: readonly PdfRect[],
  doubtful: readonly PdfRect[]
) {
  let leftOut = 0;
  let inDoubt = 0;
  const filter = exportTextFilter(unseen);
  const kept = items.map((item) => {
    const placed = placedItem(item);
    const span = itemSpan(placed);
    const read = filter(placed.str, span);
    leftOut += read.leftOut;
    if (read.text.trim() !== '' && spanTouches(span, doubtful)) inDoubt += 1;
    return read.leftOut > 0 ? { ...item, str: read.text } : item;
  });
  return { kept, leftOut, inDoubt };
}

/** Opens the document ONCE; the caller asks for pages and then closes it. */
export async function openPdfText(bytes: Uint8Array): Promise<TextSource> {
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsModule;
  const parameters: PdfJsParameters = { data: new Uint8Array(bytes), isEvalSupported: false };
  const fonts = standardFontsPath();
  if (fonts !== undefined) parameters.standardFontDataUrl = fonts;

  const unseen = await readUnseen(bytes);
  const passages = new Map<number, number>();
  const doubts = new Map<number, number>();
  const task = pdfjs.getDocument(parameters);
  const document = await task.promise;
  return {
    async pageText(page: number): Promise<string> {
      if (!Number.isInteger(page) || page < 1 || page > document.numPages) {
        throw new RangeError(
          `Page ${page} is not in this document – it has ${countOf(document.numPages, 'page')}.`
        );
      }
      const content = await (await document.getPage(page)).getTextContent();
      const read = seenItems(content.items, unseen.boxesOn(page), unseen.doubtfulOn(page));
      passages.set(page, read.leftOut);
      doubts.set(page, read.inDoubt);
      const kept = read.kept;
      return joinItems(kept);
    },
    close: () => task.destroy(),
    leftOut: () => ({
      passages,
      inDoubt: doubts,
      unchecked: unseen.unchecked.filter((page) => passages.has(page)),
    }),
  };
}
