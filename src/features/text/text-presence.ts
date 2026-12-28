/**
 * Whether the document in front has any words in it at all – the question Edit
 * text asks BEFORE it arms. On a scan (pages that are only pictures) there is
 * nothing to change, and arming the tool anyway left a pressed button, a hint
 * about dashed boxes, and a page with none: the attorney was told what to click
 * by one part of the screen and that there was nothing to click by another.
 *
 * Read once per copy of the document, as soon as it is in front, from the copy
 * the viewer has already opened: a typed document answers on its first page,
 * and only a document with no words anywhere is read to the end. Recognised
 * text over a scan counts as words – Recognize text (OCR) has been run, and the
 * page itself says why its words cannot be retyped.
 */

import { useEffect } from 'react';
import { create } from 'zustand';

export type TextPresence = 'checking' | 'text' | 'none';

interface PresenceState {
  /** The copy of the document the answer is about. */
  bytes: Uint8Array | null;
  presence: TextPresence;
}

export const useTextPresenceStore = create<PresenceState>(() => ({
  bytes: null,
  presence: 'checking',
}));

/** What is known about these bytes; 'checking' until their answer is in. */
export function textPresenceOf(bytes: Uint8Array): TextPresence {
  const state = useTextPresenceStore.getState();
  return state.bytes === bytes ? state.presence : 'checking';
}

export function useTextPresence(bytes: Uint8Array): TextPresence {
  return useTextPresenceStore((state) => (state.bytes === bytes ? state.presence : 'checking'));
}

export interface PageTextSource {
  pageCount: number;
  hasText(page: number): Promise<boolean>;
}

/** True at the first page with a word on it, so a typed document is read no further than page 1. */
export async function anyPageHasText(source: PageTextSource): Promise<boolean> {
  for (let page = 1; page <= source.pageCount; page += 1) {
    if (await source.hasText(page)) return true;
  }
  return false;
}

function hasWords(item: unknown): boolean {
  if (typeof item !== 'object' || item === null) return false;
  const text = (item as { str?: unknown }).str;
  return typeof text === 'string' && text.trim() !== '';
}

/** The little of a pdfjs document this needs, so it can be tested without one. */
export interface OpenedDocument {
  numPages: number;
  getPage(page: number): Promise<{ getTextContent(): Promise<{ items: readonly unknown[] }> }>;
}

/** The viewer's shared copy of a document: borrowed, read, handed back. */
export interface DocumentLender {
  acquire(bytes: Uint8Array): Promise<OpenedDocument>;
  release(bytes: Uint8Array): void;
}

async function readPresence(bytes: Uint8Array, lender: DocumentLender): Promise<TextPresence> {
  const document = await lender.acquire(bytes);
  try {
    const found = await anyPageHasText({
      pageCount: document.numPages,
      hasText: async (page) =>
        (await (await document.getPage(page)).getTextContent()).items.some(hasWords),
    });
    return found ? 'text' : 'none';
  } finally {
    lender.release(bytes);
  }
}

/** Keeps the answer for the document in front current; mounted while one is open. */
export function useTextPresenceCheck(bytes: Uint8Array, lender: DocumentLender): void {
  useEffect(() => {
    useTextPresenceStore.setState({ bytes, presence: 'checking' });
    readPresence(bytes, lender)
      .then((presence) => {
        if (useTextPresenceStore.getState().bytes === bytes) {
          useTextPresenceStore.setState({ presence });
        }
      })
      // Not knowing is never a reason to refuse: the tool arms, and each page explains itself.
      .catch(() => undefined);
  }, [bytes, lender]);
}
