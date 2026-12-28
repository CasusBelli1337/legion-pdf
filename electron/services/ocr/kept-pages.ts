/**
 * Pages already read, kept against the exact bytes they were read from, so a
 * run stopped for memory (or by the attorney, or by one bad page) goes on
 * instead of starting over. Changing or closing the document lets them go by
 * itself: nothing else holds the old bytes.
 */

import type { OcrOptions } from '@shared/types';
import type { OcrPageWords } from '@core/ocr';

export type ReadPages = Map<number, OcrPageWords>;

/** The same page read at another size or in another language is another reading. */
function readingOf({ language, dpi }: OcrOptions): string {
  return `${language}@${dpi}`;
}

export class KeptPages {
  private readonly byBytes = new WeakMap<Uint8Array, Map<string, ReadPages>>();

  /** The live map for these bytes: what a run adds to it is kept from that moment. */
  of(bytes: Uint8Array, options: OcrOptions): ReadPages {
    const readings = this.byBytes.get(bytes) ?? new Map<string, ReadPages>();
    this.byBytes.set(bytes, readings);
    const key = readingOf(options);
    const pages: ReadPages = readings.get(key) ?? new Map();
    readings.set(key, pages);
    return pages;
  }

  forget(bytes: Uint8Array): void {
    this.byBytes.delete(bytes);
  }
}
