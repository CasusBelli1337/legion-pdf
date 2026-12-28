/**
 * "Where is each character of this page's text" – one answer per open
 * document, shared by Find, search-and-redact and the selection menu, so the
 * three can never disagree about where a word is.
 *
 * Text is cheap and read for every page; glyph positions need the page's whole
 * operator list, so they are read only for pages something was found or
 * selected on, and remembered.
 */

import { OPS } from 'pdfjs-dist';
import type { PDFDocumentProxy } from '../pdfjs';
import { searchTextOf } from './page-search-text';
import type { PageSearchText } from './page-search-text';
import { unmappedPageText } from './page-text-map';
import type { PageTextMap } from './page-text-map';
import { readPictureShare } from './picture-share';
import { readPageTextMap } from './read-page-text';
import type { GlyphSourcePage } from './read-page-text';

export interface DocumentText {
  pageCount: number;
  /** pdfjs' text items for a page, markers included – the text layer's own indices. */
  items(page: number): Promise<readonly unknown[]>;
  /** The page's runs with no glyphs tied: where the lines sit, which is enough to match. */
  plain(page: number): Promise<PageTextMap>;
  /** The page's text folded for matching. Needs no glyph positions. */
  searchText(page: number): Promise<PageSearchText>;
  /** The page's text tied to the glyphs that draw it, with text drawn off the page added at the end. */
  map(page: number): Promise<PageTextMap>;
  /** Everything in `map`, folded for matching: what redaction searches, hidden text included. */
  fullSearchText(page: number): Promise<PageSearchText>;
  /** How much of the page its pictures cover, 0 to 1. */
  pictureShare(page: number): Promise<number>;
}

function remembered<T>(read: (page: number) => Promise<T>): (page: number) => Promise<T> {
  const cache = new Map<number, Promise<T>>();
  return (page) => {
    let pending = cache.get(page);
    if (pending === undefined) {
      pending = read(page);
      // A failed read is not remembered: the next ask tries again.
      pending.catch(() => cache.delete(page));
      cache.set(page, pending);
    }
    return pending;
  };
}

function create(document: PDFDocumentProxy): DocumentText {
  const items = remembered(async (page) => {
    const content = await document.getPage(page).then((proxy) => proxy.getTextContent());
    return content.items as readonly unknown[];
  });
  const map = remembered(async (page) => {
    const proxy = (await document.getPage(page)) as unknown as GlyphSourcePage;
    return readPageTextMap(proxy, OPS, await items(page));
  });
  const plain = remembered(async (page) => unmappedPageText(await items(page)));
  const searchText = remembered(async (page) => searchTextOf(await plain(page)));
  const fullSearchText = remembered(async (page) => searchTextOf(await map(page)));
  const pictureShare = remembered(async (page) =>
    readPictureShare((await document.getPage(page)) as unknown as GlyphSourcePage, OPS)
  );
  const pageCount = document.numPages;
  return { pageCount, items, plain, searchText, map, fullSearchText, pictureShare };
}

const services = new WeakMap<PDFDocumentProxy, DocumentText>();

/** The one text service of an open pdfjs document. */
export function documentTextOf(document: PDFDocumentProxy): DocumentText {
  let service = services.get(document);
  if (service === undefined) {
    service = create(document);
    services.set(document, service);
  }
  return service;
}
