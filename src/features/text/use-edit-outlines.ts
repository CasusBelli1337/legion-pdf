/**
 * Which paragraphs can be edited, page by page, for the dashed outlines the
 * Edit tool draws. A page is asked about the first time it comes on screen
 * with the tool armed, and never again for the same bytes — so scrolling an
 * 89-page memo asks 89 questions at most, a few at a time.
 *
 * The cache belongs to one exact copy of the document. Every edit, undo and
 * redo swaps new bytes into the session, and outlines read from the old bytes
 * would promise paragraphs that have moved; a new `bytes` therefore starts an
 * empty cache rather than patching the old one.
 */

import { useCallback, useRef, useState } from 'react';
import type { PageTextBlocks } from '@shared/types';

export interface EditOutlines {
  /** What is known about a page; undefined until its answer arrives. */
  of(page: number): PageTextBlocks | undefined;
  /** Asks about a page once. Safe to call on every render. */
  want(page: number): void;
}

type Fetch = (docId: string, page: number) => Promise<PageTextBlocks>;

/** One document revision's answers, and the questions still in the air. */
export class OutlineCache {
  readonly pages = new Map<number, PageTextBlocks>();
  private readonly asked = new Set<number>();

  constructor(readonly bytes: Uint8Array) {}

  /** True the first time a page is claimed; the caller then fetches it. */
  claim(page: number): boolean {
    if (this.asked.has(page)) return false;
    this.asked.add(page);
    return true;
  }

  /**
   * A page the engine could not read is recorded as such, so the page says so.
   * Leaving it unanswered showed the attorney an armed tool and a page with no
   * outlines and no reason — a court form whose content was stored one way the
   * reader had not met looked exactly like a page still loading.
   */
  fail(page: number): void {
    this.pages.set(page, { page, blocks: [], uneditable: 'unreadable' });
  }
}

const fetchBlocks: Fetch = (docId, page) => window.librarius.edit.blocks(docId, page);

export function useEditOutlines(
  docId: string,
  bytes: Uint8Array,
  fetch: Fetch = fetchBlocks
): EditOutlines {
  const cache = useRef(new OutlineCache(bytes));
  // Bumped when an answer lands, so whoever draws the outlines draws them again.
  const [version, setVersion] = useState(0);

  const want = useCallback(
    (page: number): void => {
      if (cache.current.bytes !== bytes) cache.current = new OutlineCache(bytes);
      const asking = cache.current;
      if (!asking.claim(page)) return;
      fetch(docId, page)
        .then((found) => {
          asking.pages.set(page, found);
          // An answer about bytes that have since been replaced is kept out of sight.
          if (cache.current === asking) setVersion((current) => current + 1);
        })
        .catch(() => {
          asking.fail(page);
          if (cache.current === asking) setVersion((current) => current + 1);
        });
    },
    [bytes, docId, fetch]
  );

  const of = useCallback(
    (page: number): PageTextBlocks | undefined =>
      cache.current.bytes === bytes ? cache.current.pages.get(page) : undefined,
    // `version` is what makes this a new function, and so a new overlay, per answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bytes, version]
  );

  return { of, want };
}
