/**
 * The glyphs nobody can see, one page at a time and the asked-for page first.
 *
 * Copy needs the answer for the page on screen before it can tell line numbers
 * from words; the whole of a 500-page file takes about four seconds. So each
 * document has one reader: it answers for the pages asked about ahead of the
 * rest, reads the rest behind them, and then lets the opened file go and keeps
 * only the answers.
 */

import { loadPdf } from '@core/ops/pdf-io';
import { bookOf } from '@core/ops/scrub-render-book';
import { unseenPageReader, type UnseenGlyphs } from '@core/ops/scrub-text-unseen';
import { Turn } from '@core/streams/turn';
import type { UnseenPage } from '@shared/unseen-text';

export function asUnseenPage({ page, boxes, unreadable, doubtful }: UnseenGlyphs): UnseenPage {
  return { page, boxes, unreadable, doubtful };
}

/** A page nobody could judge: nothing on it is treated as unseen. */
export function unreadablePage(page: number): UnseenPage {
  return { page, boxes: [], unreadable: true, doubtful: [] };
}

interface Waiting {
  page: number;
  answer(page: UnseenPage): void;
}

class UnseenReader {
  private readonly known = new Map<number, UnseenPage>();
  private readonly waiting: Waiting[] = [];
  /** Set once every page is read, or the file could not be opened at all. */
  private finished = false;

  constructor(bytes: Uint8Array) {
    void this.readAll(bytes)
      .catch(() => undefined)
      .finally(() => {
        this.finished = true;
        for (const each of this.waiting.splice(0)) each.answer(this.settled(each.page));
      });
  }

  on(page: number): Promise<UnseenPage> {
    if (this.finished || this.known.has(page)) return Promise.resolve(this.settled(page));
    return new Promise((answer) => this.waiting.push({ page, answer }));
  }

  private settled(page: number): UnseenPage {
    return this.known.get(page) ?? unreadablePage(page);
  }

  private async readAll(bytes: Uint8Array): Promise<void> {
    const document = await loadPdf(bytes, 'document');
    const readOne = unseenPageReader(document, bookOf(bytes));
    const count = document.getPageCount();
    const turn = new Turn();
    let next = 1;
    while (this.known.size < count) {
      await turn.giveWay();
      const asked = this.waiting.shift();
      if (asked !== undefined) {
        if (asked.page <= count) await this.read(asked.page, readOne);
        asked.answer(this.settled(asked.page));
        continue;
      }
      while (this.known.has(next)) next += 1;
      await this.read(next, readOne);
    }
  }

  private async read(page: number, readOne: (page: number) => Promise<UnseenGlyphs>) {
    if (this.known.has(page)) return;
    const found = await readOne(page).then(asUnseenPage, () => unreadablePage(page));
    this.known.set(page, found);
  }
}

const READERS = new WeakMap<Uint8Array, UnseenReader>();

/** These pages' unseen glyphs, in the order asked. */
export function unseenOnPages(bytes: Uint8Array, pages: readonly number[]): Promise<UnseenPage[]> {
  const reader = READERS.get(bytes) ?? new UnseenReader(bytes);
  READERS.set(bytes, reader);
  return Promise.all(pages.map((page) => reader.on(page)));
}
