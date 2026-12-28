/**
 * Reading one page's text and glyph positions out of pdfjs. Takes a page and
 * pdfjs' OPS table as arguments so the same code runs in the app and in Node
 * (the measurement script and the tests).
 */

import type { FontLike } from './glyph-state';
import { walkGlyphs } from './glyph-walk';
import type { OperatorList, OpsTable, PageGlyph } from './glyph-walk';
import { mapPageText } from './page-text-map';
import type { PageTextMap } from './page-text-map';

/** The slice of a pdfjs page this needs. */
export interface GlyphSourcePage {
  getOperatorList(parameters?: { annotationMode?: number }): Promise<OperatorList>;
  getTextContent(): Promise<{ items: readonly unknown[] }>;
  commonObjs: { get(name: string): unknown };
  /** The page's box, [x0, y0, x1, y1]. */
  view?: readonly number[];
  cleanup?(): boolean;
}

/** pdfjs' AnnotationMode.DISABLE: a note's or a form field's appearance is not page text. */
const NO_ANNOTATIONS = 0;

function fontLookup(page: GlyphSourcePage): (name: string) => FontLike | null {
  return (name) => {
    try {
      const font = page.commonObjs.get(name);
      return typeof font === 'object' && font !== null ? (font as FontLike) : null;
    } catch {
      // A font pdfjs could not load draws nothing it can place.
      return null;
    }
  };
}

/** Every glyph the page draws, with its box. */
export async function readPageGlyphs(page: GlyphSourcePage, ops: OpsTable): Promise<PageGlyph[]> {
  const list = await page.getOperatorList({ annotationMode: NO_ANNOTATIONS });
  const glyphs = walkGlyphs(list, ops, fontLookup(page), page.view);
  try {
    // The operator list holds every decoded picture of the page; a scan's is tens of megabytes.
    page.cleanup?.();
  } catch {
    // A page that is drawing right now keeps its resources; nothing to do.
  }
  return glyphs;
}

/** The page's text tied to its glyphs. `items` is what `getTextContent` returned for this page. */
export async function readPageTextMap(
  page: GlyphSourcePage,
  ops: OpsTable,
  items?: readonly unknown[]
): Promise<PageTextMap> {
  const runs = items ?? (await page.getTextContent()).items;
  const map = mapPageText(runs, await readPageGlyphs(page, ops));
  return page.view === undefined ? map : { ...map, view: page.view };
}
