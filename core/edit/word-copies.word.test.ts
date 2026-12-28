/**
 * The red team's finding, as this repository's own test: a pleading Word
 * printed with bookmarks from its headings (qa/fixtures/word-export/
 * pleading-word-bookmarks.pdf – the corpus document with Word's PDF bookmarks
 * on). Editing or covering the heading "I. INTRODUCTION" used to leave the word
 * in the Bookmarks pane, where any reader could still find it.
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { applyWhiteout } from '@core/stamps';
import { extractAllText, extractTextItems } from '@core/ocr/pdfjs-extract.testkit';
import { readOutline } from '../ops/bookmarks-read';
import { setWordCopies } from './copy-ops';
import { inspectTextAt } from './inspect-text';
import { listTextBlocks } from './list-blocks';
import { replaceText } from './replace-text';

const FIXTURE = fileURLToPath(
  new URL('../../qa/fixtures/word-export/pleading-word-bookmarks.pdf', import.meta.url)
);
const WORD = 'INTRODUCTION';

async function open(): Promise<Uint8Array> {
  return new Uint8Array(await readFile(FIXTURE));
}

async function titles(bytes: Uint8Array): Promise<string[]> {
  const flat = (nodes: ReturnType<typeof readOutline>): string[] =>
    nodes.flatMap((node) => [node.title, ...flat(node.children)]);
  return flat(readOutline(await PDFDocument.load(bytes, { updateMetadata: false })));
}

/** Anywhere a reader can find the word: the pages' text and the bookmarks. */
async function findable(bytes: Uint8Array): Promise<boolean> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages = await extractAllText(bytes, document.getPageCount());
  return [...pages, ...(await titles(bytes))].some((text) => text.includes(WORD));
}

/** The editable paragraph holding the heading, as the Edit tool opens it. */
async function heading(bytes: Uint8Array) {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  for (const outline of (await listTextBlocks(document, 1)).blocks) {
    const block = await inspectTextAt(document, { page: 1, at: outline.anchor });
    if (block?.text.includes(WORD) === true) return block;
  }
  throw new Error('fixture changed: no paragraph holds the heading');
}

describe('a Word pleading with bookmarks from its headings', () => {
  it('starts with the heading in the page and in the Bookmarks pane', async () => {
    const bytes = await open();
    expect(await titles(bytes)).toContain('I.  INTRODUCTION');
    expect(await findable(bytes)).toBe(true);
  });

  it('Edit text: the bookmark that said exactly the old heading follows it, and the receipt says so', async () => {
    const bytes = await open();
    const block = await heading(bytes);
    const result = await replaceText(bytes, { page: 1, block, text: 'I. BACKGROUND' });
    expect(await titles(result.bytes)).toContain('I. BACKGROUND');
    expect(await findable(result.bytes)).toBe(false);
    expect(result.detail?.copies?.updated).toHaveLength(1);
    expect(result.detail?.copies?.left).toEqual([]);
    expect(result.detail?.notes).toContain('The bookmark “I. INTRODUCTION” was updated to match.');
  });

  it('Cover and retype: the receipt names the bookmark, and taking the offer removes the word', async () => {
    const bytes = await open();
    const item = (await extractTextItems(bytes, 1)).find((each) => each.str.includes(WORD));
    if (item === undefined) throw new Error('fixture changed');
    const rect = { x: item.x - 1, y: item.y - 3, width: item.width + 2, height: 15 };
    const covered = await applyWhiteout(bytes, { page: 1, rect, removeCoveredText: true });
    const left = covered.detail?.copies?.left ?? [];
    expect(left).toEqual([
      expect.objectContaining({ kind: 'bookmark', text: 'I.  INTRODUCTION', proposed: 'I.' }),
    ]);
    expect(covered.detail?.notes).toContain(
      'The covered words are still in the bookmark “I. INTRODUCTION”.'
    );
    // Never changed silently: until the attorney takes the offer the bookmark still says it.
    expect(await titles(covered.bytes)).toContain('I.  INTRODUCTION');

    const taken = await setWordCopies(covered.bytes, { changes: left });
    expect(await findable(taken.bytes)).toBe(false);
    expect(await titles(taken.bytes)).toContain('I.');
  });
});
