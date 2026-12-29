/**
 * `SelectCopyEngine` from `contract.ts`, assembled from the pure passes and
 * given the one thing they cannot have: memory of the whole document.
 *
 * Two things need the document rather than the page. Headers and footers are
 * only recognisable as repetition, so a sample of pages is read once and cached.
 * And a printed page number is believed far more readily when the page before
 * it printed one less — which is how volume 3 of a transcript, printed 412 on
 * PDF page 7, survives a rule that otherwise trusts closeness to the PDF index.
 *
 * The cache is per document because the engine is per document: a new file gets
 * a new engine, so nothing classified for one PDF can be read against another.
 */

import type { CiteRange, DocumentRange, PageClassification, SelectCopyEngine } from './contract';
import { citeForSelection } from './cite';
import { blocksOf } from './copied-slices';
import { refuseUnchecked, verifyCopy } from './copy-check';
import { isDocumentRange, pagesOfRange, slicesOnPage } from './document-range';
import { asSelection, isSelectedRuns, normalizeRuns, runsFromSelection } from './dom-selection';
import type { SelectedRun } from './dom-selection';
import { classifyPage } from './page-classifier';
import type { ClassifiedPage, DocumentContext, PageInput } from './page-classifier';
import { NEIGHBOUR_REACH, settlePrintedNumber } from './printed-page';
import type { PageNumberCandidate } from './printed-page';
import { repeatedBandText, sharedBandText } from './repeated-bands';
import { pageQuads, wholeRunPlacer } from './selection-quads';
import type { SlicePlacer } from './selection-quads';
import { copiedLinesFor } from './smart-text';
import type { PageSelection } from './smart-text';

import { selectionReadOn } from '../../components/viewer/selection-model';
import { watermarkItems } from '../../lib/layout/watermark';
import { MARKUP_PAGE_LIMIT, PAGES_PER_BREATH } from './selection-payload';
import type {
  CopiedText,
  OnReadProgress,
  SelectionPage,
  SelectionPayload,
} from './selection-payload';

export type { SlicePlacer } from './selection-quads';
export { MARKUP_PAGE_LIMIT } from './selection-payload';
export type {
  CopiedText,
  OnReadProgress,
  ReadProgress,
  SelectionPage,
  SelectionPayload,
} from './selection-payload';

/** Where the engine gets its pages. One implementation reads pdfjs; tests hand pages in. */
export interface PageItemSource {
  docId: string;
  pageCount: number;
  loadPage(page: number): Promise<PageInput>;
  /**
   * Where slices of a page's runs are really drawn, glyph by glyph (the
   * document's text service, `lib/glyphs`). Without it nothing is guessed: a
   * selected stretch boxes the whole run it sits in.
   */
  loadPlacer?(page: number): Promise<SlicePlacer>;
}

/** The engine plus the one extra the selection menu needs: everything in one pass. */
export interface SelectCopyEngineHandle extends SelectCopyEngine {
  docId: string;
  selectionPayload(
    selection: unknown,
    onProgress?: OnReadProgress
  ): Promise<SelectionPayload | null>;
  /**
   * The text to put on the clipboard, or null when the selection holds no body
   * text. Rejects with `PartialCopyError` rather than hand back part of it.
   */
  copyText(selection: unknown, onProgress?: OnReadProgress): Promise<CopiedText | null>;
  /** The document's source label, e.g. "Hollis Decl.". '' when unset. */
  readonly citePrefix: string;
  setCitePrefix(prefix: string): void;
}

/** Pages read to learn the running head. More than this buys nothing. */
const CONTEXT_SAMPLE = 8;

function sampledPages(pageCount: number): number[] {
  const wanted = Math.min(CONTEXT_SAMPLE, pageCount);
  const step = Math.max(1, Math.floor(pageCount / wanted));
  const pages: number[] = [];
  for (let page = 1; page <= pageCount && pages.length < wanted; page += step) pages.push(page);
  return pages;
}

/** The page and the pages within reach of it, the ones its numbering is checked against. */
function neighboursOf(page: number, pageCount: number): number[] {
  const pages: number[] = [];
  const last = Math.min(pageCount, page + NEIGHBOUR_REACH);
  for (let each = Math.max(1, page - NEIGHBOUR_REACH); each <= last; each += 1) pages.push(each);
  return pages;
}

function inputOf(page: ClassifiedPage): PageInput {
  const items = page.positioned.map((entry) => entry.item);
  return { page: page.classification.page, items, size: page.size };
}

class Engine implements SelectCopyEngineHandle {
  readonly docId: string;
  readonly #source: PageItemSource;
  readonly #pages = new Map<number, Promise<ClassifiedPage>>();
  readonly #settled = new Map<number, Promise<ClassifiedPage>>();
  /** Pages whose text main could not check for words nobody can see (`PageInput.unchecked`). */
  readonly #unchecked = new Set<number>();
  #context: Promise<DocumentContext> | null = null;
  #citePrefix = '';

  constructor(source: PageItemSource) {
    this.#source = source;
    this.docId = source.docId;
  }

  get citePrefix(): string {
    return this.#citePrefix;
  }

  setCitePrefix(prefix: string): void {
    this.#citePrefix = prefix.trim();
  }

  async classifyPage(page: number): Promise<PageClassification> {
    const classified = await this.#reconciled(page);
    const blocks = [...blocksOf(classified)].map(([itemIndex, tag]) => ({ itemIndex, ...tag }));
    return blocks.length === 0
      ? classified.classification
      : { ...classified.classification, blocks };
  }

  async smartText(selection: unknown): Promise<string> {
    return (await this.copyText(selection))?.text ?? '';
  }

  async citeFor(selection: unknown): Promise<CiteRange | null> {
    const { selections } = await this.#selectionsFor(selection);
    return citeForSelection(selections, this.#citePrefix).cite;
  }

  async copyText(selection: unknown, onProgress?: OnReadProgress): Promise<CopiedText | null> {
    const { selections, expected, unchecked } = await this.#checked(selection, onProgress);
    refuseUnchecked(unchecked);
    const copied = copiedLinesFor(selections);
    const count = verifyCopy(selections, expected, copied);
    return copied.text.length === 0 ? null : { text: copied.text, ...count };
  }

  async selectionPayload(
    selection: unknown,
    onProgress?: OnReadProgress
  ): Promise<SelectionPayload | null> {
    const readOn = selectionReadOn(this.docId);
    const { selections, expected, unchecked } = await this.#checked(selection, onProgress);
    if (selections.length === 0) return null;
    const copied = copiedLinesFor(selections);
    const count = verifyCopy(selections, expected, copied);
    if (copied.text.length === 0) return null;
    const { cite, confidence } = citeForSelection(selections, this.#citePrefix);
    const marksWithheld = selections.length > MARKUP_PAGE_LIMIT;
    const pages = marksWithheld
      ? []
      : await Promise.all(selections.map((each) => this.#pageQuads(each)));
    return {
      docId: this.docId,
      readOn,
      text: copied.text,
      cite,
      citeConfidence: confidence,
      pages: pages.filter((entry) => entry.quads.length > 0),
      count,
      marksWithheld,
      uncheckedPages: unchecked,
      unmarkedPages: pages
        .filter((entry) => entry.quads.length === 0 && entry.text !== '')
        .map((entry) => entry.page),
    };
  }

  async #pageQuads(selection: PageSelection): Promise<SelectionPage> {
    const page = selection.page.classification.page;
    const placer = (await this.#source.loadPlacer?.(page)) ?? wholeRunPlacer(selection);
    return pageQuads(selection, placer);
  }

  /** The document-wide facts, read once and shared by every page after. */
  #documentContext(): Promise<DocumentContext> {
    this.#context ??= (async () => {
      const pages = await Promise.all(
        sampledPages(this.#source.pageCount).map(async (page) => {
          const input = await this.#source.loadPage(page);
          return { input, items: classifyPage(input).positioned, size: input.size };
        })
      );
      return {
        repeatedBandText: repeatedBandText(pages),
        sharedBandText: sharedBandText(pages),
        sample: pages.map(({ input }) => input),
      };
    })();
    return this.#context;
  }

  #classified(page: number): Promise<ClassifiedPage> {
    if (page < 1 || page > this.#source.pageCount) {
      return Promise.reject(new RangeError(`Page ${page} is outside this document.`));
    }
    const cached = this.#pages.get(page);
    if (cached !== undefined) return cached;
    const pending = (async () => {
      const context = await this.#documentContext();
      const input = await this.#source.loadPage(page);
      if (input.unchecked === true) this.#unchecked.add(page);
      return classifyPage(input, context);
    })();
    this.#pages.set(page, pending);
    return pending;
  }

  /**
   * The page, with its printed number settled against the pages either side.
   * A condensed sheet is exempt: its number is printed on its own mini-pages,
   * and four transcript pages per sheet never run consecutively sheet to sheet.
   */
  #reconciled(page: number): Promise<ClassifiedPage> {
    const cached = this.#settled.get(page);
    if (cached !== undefined) return cached;
    const pending = this.#settle(page);
    this.#settled.set(page, pending);
    return pending;
  }

  async #settle(page: number): Promise<ClassifiedPage> {
    const own = await this.#classified(page);
    const context = await this.#documentContext();
    const nearby = new Map<number, readonly PageNumberCandidate[]>();
    const seen = new Map((context.sample ?? []).map((each) => [each.page, each]));
    for (const each of neighboursOf(page, this.#source.pageCount)) {
      const classified = await this.#classified(each);
      seen.set(each, inputOf(classified));
      if (classified.regions.length === 1) nearby.set(each, classified.numberCandidates);
    }
    const input = inputOf(own);
    const watermark = watermarkItems(input, [...seen.values()]);
    // A condensed sheet's own numbers stand; only a watermark changes how it reads.
    if (own.regions.length > 1 && watermark.size === 0) return own;
    return classifyPage(input, context, { printed: settlePrintedNumber(page, nearby), watermark });
  }

  /**
   * The selection, and those of its pages that could not be checked. A page is asked
   * about once more first: the last answer can have failed for a passing reason.
   */
  async #checked(
    selection: unknown,
    onProgress?: OnReadProgress
  ): Promise<Read & { unchecked: number[] }> {
    // Fixed now: the browser's selection can be another one by the second reading.
    const fixed = isDocumentRange(selection) ? selection : runsOf(selection);
    const first = await this.#selectionsFor(fixed, onProgress);
    const failed = first.expected.filter((page) => this.#unchecked.has(page));
    if (failed.length === 0) return { ...first, unchecked: [] };
    for (const page of failed) {
      this.#unchecked.delete(page);
      this.#pages.delete(page);
      this.#settled.delete(page);
    }
    const again = await this.#selectionsFor(fixed, onProgress);
    return { ...again, unchecked: again.expected.filter((page) => this.#unchecked.has(page)) };
  }

  async #selectionsFor(selection: unknown, onProgress?: OnReadProgress): Promise<Read> {
    if (isDocumentRange(selection)) return this.#readRange(selection, onProgress);
    const runs = runsOf(selection);
    const pages = [...new Set(runs.map((run) => run.page))].sort((a, b) => a - b);
    const classified = await Promise.all(pages.map((page) => this.#reconciled(page)));
    const selections = classified.map((page, index) => ({
      page,
      slices: runs
        .filter((run) => run.page === pages[index])
        .map((run) => ({ itemIndex: run.itemIndex, from: run.from, to: run.to })),
    }));
    return { selections, expected: pages };
  }

  /**
   * A selection kept as two positions is read from the FILE, page by page –
   * every page between its ends, whether or not the viewer has it on screen.
   */
  async #readRange(range: DocumentRange, onProgress?: OnReadProgress): Promise<Read> {
    const expected = pagesOfRange(range, this.#source.pageCount);
    const selections: PageSelection[] = [];
    for (const [index, number] of expected.entries()) {
      const page = await this.#reconciled(number);
      const lengths = page.positioned.map((entry) => entry.item.str.length);
      const only = range.only?.page === number ? range.only : undefined;
      const slices = slicesOnPage(range, number, lengths);
      selections.push(only === undefined ? { page, slices } : { page, slices, only });
      onProgress?.({ page: index + 1, of: expected.length });
      if ((index + 1) % PAGES_PER_BREATH === 0) await breathe();
    }
    return { selections, expected };
  }
}

/** The pages a selection was read from, and the pages it should have been. */
interface Read {
  selections: PageSelection[];
  expected: number[];
}

function breathe(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function runsOf(selection: unknown): SelectedRun[] {
  if (isSelectedRuns(selection)) return normalizeRuns(selection);
  return runsFromSelection(asSelection(selection));
}

export function createSelectCopyEngine(source: PageItemSource): SelectCopyEngineHandle {
  return new Engine(source);
}
