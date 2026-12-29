import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../app/store';
import { UncheckedCopyError } from '../../features/select-copy/copy-check';
import { wholeDocument } from '../../lib/document-range';
import type { Copier } from './page-classification';
import { copyFromFile, isViewerSelection } from './use-smart-copy';
import type { ContainerLike, CopyRequest, SelectionLike } from './use-smart-copy';

/**
 * F-3. Ctrl+C used to be Chromium's native copy of the text layer, so an
 * attorney got the transcript with its per-line breaks and a broken hyphen
 * instead of the paragraph the right-click menu gives. Pinned here: whether the
 * selection is even the document's, and that nothing is copied which could not be
 * read whole and checked.
 */

const PAGE_TEXT = { id: 'span-in-page' };
const CHAT_TEXT = { id: 'span-in-centurion' };

function pageRun(...nodes: unknown[]): ContainerLike {
  return { contains: (node) => nodes.includes(node) };
}

function selectionOf(anchorNode: unknown, focusNode: unknown = anchorNode): SelectionLike {
  return { isCollapsed: false, anchorNode, focusNode };
}

describe('deciding whether a selection is the document', () => {
  it('claims a selection that lives inside the page run', () => {
    expect(isViewerSelection(selectionOf(PAGE_TEXT), pageRun(PAGE_TEXT))).toBe(true);
  });

  // The find bar and the Centurion chat are outside the scroll container, and
  // copying from them must behave exactly as it always has.
  it('leaves a selection outside the page run alone', () => {
    expect(isViewerSelection(selectionOf(CHAT_TEXT), pageRun(PAGE_TEXT))).toBe(false);
  });

  it('leaves a selection that only STARTS in the document alone', () => {
    expect(isViewerSelection(selectionOf(PAGE_TEXT, CHAT_TEXT), pageRun(PAGE_TEXT))).toBe(false);
  });

  it('ignores a caret that has selected nothing', () => {
    const caret: SelectionLike = { isCollapsed: true, anchorNode: PAGE_TEXT, focusNode: PAGE_TEXT };

    expect(isViewerSelection(caret, pageRun(PAGE_TEXT))).toBe(false);
  });

  it('is false when there is no selection or no viewer on screen', () => {
    expect(isViewerSelection(null, pageRun(PAGE_TEXT))).toBe(false);
    expect(isViewerSelection(selectionOf(PAGE_TEXT), null)).toBe(false);
    expect(isViewerSelection(selectionOf(null), pageRun(PAGE_TEXT))).toBe(false);
  });
});

describe('Ctrl+C on the pages', () => {
  const RANGE = wholeDocument(1);
  const counts = { pages: 1, firstPage: 1, lastPage: 1, lines: 2, pagesWithoutText: [] };
  const run = (copyText: Copier['copyText'], over: Partial<CopyRequest> = {}) => {
    const writeText = vi.fn(async (): Promise<void> => undefined);
    const copier = Promise.resolve({ copyText });
    const request = { copier, range: RANGE, docId: 'd', writeText, isLatest: () => true, ...over };
    return { writeText, done: copyFromFile(request) };
  };
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    useAppStore.setState({ notice: null, error: null });
  });

  it('writes the flowing prose the menu Copy writes, and says so', async () => {
    const { writeText, done } = run(async () => ({ text: 'Q. Did you sign? A. Yes.', ...counts }));
    expect(await done).toBe(true);
    expect(writeText).toHaveBeenCalledWith('Q. Did you sign? A. Yes.');
    expect(useAppStore.getState().notice).toBe('Copied page 1: 2 lines.');
  });

  // The browser's own copy used to stay on the clipboard here, hidden words and all.
  it('writes nothing, and says why, when the page could not be checked for hidden text', async () => {
    const { writeText, done } = run(() => Promise.reject(new UncheckedCopyError([3])));
    expect(await done).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
    expect(useAppStore.getState().error).toMatch(
      /^Nothing was copied\. Page 3 could not be checked for text nobody can see/
    );
  });

  it('writes nothing when the text cannot be read at all', async () => {
    const { writeText, done } = run(async () => null, { copier: Promise.resolve(null) });
    expect(await done).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
    expect(useAppStore.getState().error).toMatch(/^Nothing was copied\./);
  });

  it('leaves the clipboard to a copy asked for later', async () => {
    const { writeText, done } = run(async () => ({ text: 'early', ...counts }), {
      isLatest: () => false,
    });
    expect(await done).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });
});

/** Drift guard: a copy in the pages never falls through to the browser's. */
it('the listener stops the browser’s copy before anything can fail', () => {
  const text = readFileSync(join(import.meta.dirname, 'use-smart-copy.ts'), 'utf8');
  const body = text.slice(text.indexOf("=== 'leave') return;"));
  expect(body.trimStart()).toMatch(/^=== 'leave'\) return;\s+event\.preventDefault\(\);/);
  const pane = readFileSync(join(import.meta.dirname, 'reference-pane.tsx'), 'utf8');
  expect(pane).toContain('useSmartCopy(view.document, session.id, scrollRef, false)');
});
