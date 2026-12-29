/**
 * The mutable core behind ViewerApi. It lives outside React state on purpose:
 * page geometry changes on every scroll and zoom, and overlays are registered
 * by panels that must not re-render the whole document to add a mark.
 *
 * The scroller and the search function are attached by the viewer when it
 * mounts; everything degrades to a no-op (never a crash) before that.
 */

import type { PageSize, PdfPoint, PdfRect, TextMatch } from '@shared/types';
import {
  clientToPdfPoint,
  pdfToClientPoint,
  type Box,
  type ClientPoint,
  type PageGeometry,
  shownTransform,
} from './page-geometry';
import { PageTooLargeError } from '../../lib/page-guard';
import type { SearchSurvey, SurveyOptions } from './document-survey';
import type { PageOverlayRenderer, SearchProgress } from './viewer-types';

export interface OverlayEntry {
  id: string;
  render: PageOverlayRenderer;
}

/** Scrolls to a page; with `area`, to that spot on it (a find hit). */
export type PageScroller = (page: number, area?: PdfRect) => void;
export type DocumentSearch = (
  query: string,
  options: SurveyOptions,
  onProgress?: SearchProgress
) => Promise<SearchSurvey>;

/** What Find shows: the hits, and the pages it could not search because they cannot be drawn. */
export type FindReport = Pick<SearchSurvey, 'matches' | 'pagesLeftOut'>;

export type PartWordCounter = (
  boxes: readonly { page: number; rect: PdfRect }[]
) => Promise<number>;

function boxOf(element: HTMLElement): Box {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

export class ViewerController {
  #geometry = new Map<number, PageGeometry>();
  #sizes = new Map<number, PageSize>();
  #overlays: OverlayEntry[] = [];
  #overlayListeners = new Set<() => void>();
  #scroller: PageScroller | null = null;
  #search: DocumentSearch | null = null;
  #partWords: PartWordCounter | null = null;

  setGeometry(page: number, geometry: PageGeometry): void {
    this.#geometry.set(page, geometry);
    this.#sizes.set(page, geometry.size);
  }

  clearGeometry(page: number): void {
    this.#geometry.delete(page);
  }

  getGeometry(page: number): PageGeometry | null {
    return this.#geometry.get(page) ?? null;
  }

  /** Page sizes learned in the background, before a page has ever been drawn. */
  setSize(page: number, size: PageSize): void {
    this.#sizes.set(page, size);
  }

  pageSize(page: number): PageSize | null {
    return this.#sizes.get(page) ?? null;
  }

  attachScroller(scroller: PageScroller): () => void {
    this.#scroller = scroller;
    return () => {
      if (this.#scroller === scroller) this.#scroller = null;
    };
  }

  attachSearch(search: DocumentSearch): () => void {
    this.#search = search;
    return () => {
      if (this.#search === search) this.#search = null;
    };
  }

  goToPage(page: number, area?: PdfRect): void {
    this.#scroller?.(page, area);
  }

  /**
   * The bare hit list (Centurion's marks, e-sign anchors, the find preview).
   * Its callers cannot say that a page was skipped, so a page too large to
   * draw still fails them as it always did, rather than leave hits out unsaid.
   */
  async findText(query: string, onProgress?: SearchProgress): Promise<TextMatch[]> {
    const { matches, pagesLeftOut } = await this.findReport(query, onProgress);
    const [first] = pagesLeftOut;
    if (first !== undefined) throw new PageTooLargeError(first);
    return matches;
  }

  /** Find's own answer: the hits, and the pages too large to draw that it had to leave out. */
  async findReport(query: string, onProgress?: SearchProgress): Promise<FindReport> {
    if (this.#search === null) return { matches: [], pagesLeftOut: [] };
    const { matches, pagesLeftOut } = await this.#search(query, { related: false }, onProgress);
    return { matches, pagesLeftOut };
  }

  attachPartWords(count: PartWordCounter): () => void {
    this.#partWords = count;
    return () => {
      if (this.#partWords === count) this.#partWords = null;
    };
  }

  /** How many of these hand-drawn boxes take only part of a word (a letter cut through, or half a word). */
  async partWordBoxes(boxes: readonly { page: number; rect: PdfRect }[]): Promise<number> {
    return this.#partWords === null ? 0 : this.#partWords(boxes);
  }

  /**
   * The search redaction runs: the hits, plus what the search could not cover
   * (picture pages, hits it could not place, related places it did not hit).
   * Null before a document's search is attached.
   */
  async surveyText(query: string, onProgress?: SearchProgress): Promise<SearchSurvey | null> {
    if (this.#search === null) return null;
    return this.#search(query, { related: true }, onProgress);
  }

  registerOverlay(id: string, render: PageOverlayRenderer): () => void {
    this.#overlays = [...this.#overlays.filter((entry) => entry.id !== id), { id, render }];
    this.#notifyOverlays();
    return () => {
      const next = this.#overlays.filter((entry) => entry.id !== id);
      if (next.length === this.#overlays.length) return;
      this.#overlays = next;
      this.#notifyOverlays();
    };
  }

  subscribeOverlays = (listener: () => void): (() => void) => {
    this.#overlayListeners.add(listener);
    return () => this.#overlayListeners.delete(listener);
  };

  /** Stable snapshot: the array identity only changes when overlays change. */
  overlaySnapshot = (): readonly OverlayEntry[] => this.#overlays;

  clientToPdf(page: number, point: ClientPoint): PdfPoint | null {
    const geometry = this.#geometry.get(page);
    if (geometry?.element == null) return null;
    const box = boxOf(geometry.element);
    return clientToPdfPoint(shownTransform(geometry, box), box, point);
  }

  pdfToClient(page: number, point: PdfPoint): ClientPoint | null {
    const geometry = this.#geometry.get(page);
    if (geometry?.element == null) return null;
    const box = boxOf(geometry.element);
    return pdfToClientPoint(shownTransform(geometry, box), box, point);
  }

  /** Where a PDF-space rectangle sits on screen, or null while its page is not mounted. */
  areaBox(page: number, area: PdfRect): Box | null {
    const first = this.pdfToClient(page, { x: area.x, y: area.y });
    const second = this.pdfToClient(page, { x: area.x + area.width, y: area.y + area.height });
    if (first === null || second === null) return null;
    return {
      left: Math.min(first.x, second.x),
      top: Math.min(first.y, second.y),
      width: Math.abs(second.x - first.x),
      height: Math.abs(second.y - first.y),
    };
  }

  /** The page's client box, or null when the page is not currently mounted. */
  pageRect(page: number): Box | null {
    const element = this.#geometry.get(page)?.element;
    return element == null ? null : boxOf(element);
  }

  #notifyOverlays(): void {
    for (const listener of this.#overlayListeners) listener();
  }
}
