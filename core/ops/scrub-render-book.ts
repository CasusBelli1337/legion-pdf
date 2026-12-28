/**
 * What the render test found, kept by page so that everything that asks "can
 * anyone see this?" – Remove hidden information, Export to Word or text, Copy,
 * the text Centurion is shown – reads one answer.
 *
 * A finding belongs to one page's drawing instructions exactly as they were
 * when the page was drawn: it is filed under the page number and a digest of
 * those bytes, so a page that has since changed simply has no finding and is
 * judged from the reading of the file alone.
 */

import { createHash } from 'node:crypto';
import type { PdfRect } from '@shared/types';
import type { Verdict } from './scrub-text-classify';

export interface PageFinding {
  /** A verdict per glyph, shaped like `PageVerdicts.shows[n].glyphs`. */
  glyphs: Verdict[][][];
  /** Where (byte offset of the instruction) a picture, graphic or shape was confirmed hidden. */
  hiddenPaints: number[];
  /** Where one the reading of the file calls unseen changed the page when taken out. */
  seenPaints: number[];
  /** Where on the page each hidden picture, graphic or shape lies: for a reader's eyes, not for removal. */
  hiddenAreas: PdfRect[];
}

export class RenderBook {
  private readonly pages = new Map<string, PageFinding | null>();
  /** Why no page could be drawn at all (an encrypted file, no window); null when drawing works. */
  unavailable: string | null = null;
  /**
   * Every page of the document these findings are filed under went through the
   * render test. False until a whole look finishes, and again once a removal
   * has rewritten pages.
   */
  thorough = false;
  /** Pages (1-based) that could not be drawn: judged from the reading of the file alone. */
  readonly notDrawn: number[] = [];

  private static key(pageNumber: number, content: Uint8Array): string {
    return `${pageNumber}:${createHash('sha1').update(content).digest('hex')}`;
  }

  /** True once the page, with exactly these instructions, has been through the test. */
  has(pageNumber: number, content: Uint8Array): boolean {
    return this.pages.has(RenderBook.key(pageNumber, content));
  }

  /** The finding, or null when the test had nothing to add or was not run on the page. */
  get(pageNumber: number, content: Uint8Array): PageFinding | null {
    return this.pages.get(RenderBook.key(pageNumber, content)) ?? null;
  }

  /** `null` records that the page was looked at and nothing on it needed drawing. */
  set(pageNumber: number, content: Uint8Array, finding: PageFinding | null): void {
    this.pages.set(RenderBook.key(pageNumber, content), finding);
  }

  get size(): number {
    return this.pages.size;
  }
}

const BOOKS = new WeakMap<Uint8Array, RenderBook>();

/**
 * The book for one document's bytes, for as long as those bytes are held: the
 * one place a look, a removal, an export and a copy of the same file meet.
 */
export function bookOf(bytes: Uint8Array): RenderBook {
  const known = BOOKS.get(bytes);
  if (known !== undefined) return known;
  const book = new RenderBook();
  BOOKS.set(bytes, book);
  return book;
}

/**
 * Files the same book under a document's new bytes. Findings are kept by page
 * number and drawing instructions, so a page a removal did not touch keeps its
 * finding and a page it rewrote simply has none.
 */
export function carryBook(from: Uint8Array, to: Uint8Array): void {
  const book = bookOf(from);
  // The rewritten pages have no finding yet: the new bytes are not looked at in full.
  if (from !== to) book.thorough = false;
  BOOKS.set(to, book);
}
