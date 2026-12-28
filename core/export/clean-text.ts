/**
 * Characters a Word file cannot hold. A .docx is XML, and XML 1.0 has no way
 * to write U+0001 or a lone surrogate: one of them anywhere in the document
 * and Word refuses to open the file at all ("Word experienced an error trying
 * to open the file"). Court forms carry them — a form font's check marks and
 * arrows are glyphs with no letter behind them, and the PDF hands over the
 * glyph's code — so a Judicial Council form exported "successfully" to a file
 * that would not open. They are taken out before anything is built, and
 * counted, so the receipt can say so.
 */

import JSZip from 'jszip';
import type { PageLayout } from '@shared/types';

/** Everything XML 1.0 forbids: C0 controls but tab, LF and CR; U+FFFE and U+FFFF; lone surrogates. */
const ILLEGAL =
  // eslint-disable-next-line no-control-regex -- the control characters are the point
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function withoutIllegalCharacters(text: string): string {
  return text.replace(ILLEGAL, '');
}

export function hasIllegalCharacters(text: string): boolean {
  ILLEGAL.lastIndex = 0;
  return ILLEGAL.test(text);
}

export const symbolsLeftOutNote = (count: number): string =>
  `${count} ${count === 1 ? 'symbol has' : 'symbols have'} no letter the file could name (a form's check marks and arrows); ${count === 1 ? 'it was' : 'they were'} left out.`;

export interface CleanPages {
  layouts: PageLayout[];
  /** How many characters were taken out, over all pages. */
  removed: number;
}

/** The pages with every character a Word file cannot hold taken out of their text. */
export function cleanPages(source: readonly PageLayout[]): CleanPages {
  let removed = 0;
  const layouts = source.map((layout) => {
    if (!layout.runs.some((run) => hasIllegalCharacters(run.text))) return layout;
    const runs = layout.runs.map((run) => {
      const text = withoutIllegalCharacters(run.text);
      removed += run.text.length - text.length;
      return text === run.text ? run : { ...run, text };
    });
    return { ...layout, runs };
  });
  return { layouts, removed };
}

export const charactersLeftOutNote = (count: number): string =>
  `${count} ${count === 1 ? 'character' : 'characters'} a Word file cannot hold ${count === 1 ? 'was' : 'were'} left out.`;

/**
 * The built file with every such character taken out of its XML parts, and
 * how many there were. The pages are cleaned before anything is built, so
 * this finds nothing unless the builder itself let one through; when it does,
 * the attorney gets a file that opens and a line in the receipt, never a
 * refusal over a character that can simply be dropped.
 */
export async function readableDocx(
  bytes: Uint8Array
): Promise<{ bytes: Uint8Array; removed: number }> {
  const zip = await JSZip.loadAsync(bytes);
  let removed = 0;
  for (const entry of zip.file(/^word\/[^/]+\.xml$/)) {
    const xml = await entry.async('string');
    if (!hasIllegalCharacters(xml)) continue;
    const clean = withoutIllegalCharacters(xml);
    removed += xml.length - clean.length;
    zip.file(entry.name, clean);
  }
  if (removed === 0) return { bytes, removed };
  return {
    bytes: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }),
    removed,
  };
}
