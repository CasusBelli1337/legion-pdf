/**
 * What the items on the selection menu actually do, written as functions
 * over a payload and a set of injected dependencies rather than as click
 * handlers — so the clipboard string an attorney gets, and the marks a redact
 * produces, are unit tested rather than eyeballed once.
 *
 * Comment opens the comments lane's editor under the selected words; the note
 * is written when the attorney saves it there (src/features/comments).
 *
 * Highlight and Redact both go through the lanes that already own them: the
 * stamp channel `stamp:highlight`, and the redaction store's `markMatches`,
 * which merges and pads the quads exactly the way a search-and-redact does.
 *
 * Highlight also goes through the stamps lane's OP-COMPLETION path rather than
 * calling the channel and walking away. Calling the channel alone put the
 * highlight in the file while the screen, the dirty flag and Undo all said
 * nothing had happened — so closing the tab threw the work away with no
 * prompt (F-2). Redact needs none of this: it only adds marks to the panel and
 * touches no bytes until the attorney destroys them.
 */

import {
  FOUND_BEFORE_CHANGE,
  whyNotMarked,
  type PagesRead,
} from '@renderer/features/page-moves/pages-now';
import { countOf } from '@shared/plural';
import { useAppStore } from '../../app/store';
import { releaseSelection } from '../../components/viewer/selection-model';
import { describeError } from '../../lib/describe-error';
import type { HighlightOptions, TextMatch } from '@shared/types';
import { runDocumentOp } from '../stamps/use-stamp-runner';
import { useRedactionStore } from '../redact/redaction-store';
import { startDraft } from '../comments/comments-store';
import type { CommentDraft } from '../comments/comments-store';
import { refuseUnchecked } from './copy-check';
import { MARKUP_PAGE_LIMIT } from './selection-payload';
import type { SelectionPayload } from './selection-payload';

export interface SelectionActionDeps {
  writeText(text: string): Promise<void>;
  highlight(docId: string, options: HighlightOptions): Promise<unknown>;
  /** False when the pages changed since the selection was read: nothing was marked. */
  markRedactions(docId: string, matches: readonly TextMatch[], readOn: PagesRead): boolean;
  /** Opens the new-comment editor tied to the selected words. */
  startComment(draft: CommentDraft): void;
  /** Runs an edit and settles it: new bytes on screen, receipt, dirty, undo. */
  runOp(docId: string, label: string, work: () => Promise<string>): Promise<unknown>;
  /** Says in the footer why an action did not happen. Never only the console. */
  report(docId: string, error: unknown): void;
}

/**
 * Selection-derived matches take ordinals far above any search hit's, because
 * the redaction store derives mark ids from the ordinal and two marks sharing
 * an id is a mark the attorney cannot delete.
 */
const SELECTION_MATCH_BASE = 1_000_000;
let nextMatchIndex = SELECTION_MATCH_BASE;

/** The text plus its cite, the way it is pasted into a brief: `… (5:10-15)`. */
export function textWithCite(payload: SelectionPayload): string {
  return payload.cite === null ? payload.text : `${payload.text} ${payload.cite.formatted}`;
}

export async function copySelection(
  payload: SelectionPayload,
  deps: SelectionActionDeps
): Promise<void> {
  refuseUnchecked(payload.uncheckedPages);
  await deps.writeText(payload.text);
}

export async function copySelectionWithCite(
  payload: SelectionPayload,
  deps: SelectionActionDeps
): Promise<void> {
  refuseUnchecked(payload.uncheckedPages);
  await deps.writeText(textWithCite(payload));
}

/** The receipt an attorney reads in the footer once the highlight has landed. */
export function highlightReceipt(areas: number, pages: readonly number[]): string {
  const what = countOf(areas, 'area');
  const where = pages.length === 1 ? `page ${pages[0]}` : countOf(pages.length, 'page');
  return `Highlighted ${what} on ${where}. Save the document to keep it.`;
}

/** A mark that would cover only part of the selection. Nothing was marked. */
export class MarksRefusedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'MarksRefusedError';
  }
}

function pageList(pages: readonly number[]): string {
  const names = pages.map(String);
  const last = names.pop();
  return names.length === 0 ? `page ${last}` : `pages ${names.join(', ')} and ${last}`;
}

/**
 * Why the selection cannot be highlighted, commented on or redacted as a
 * whole, in a sentence for the attorney – or null when it can. A mark that
 * covered some of the selected pages and not others would look finished.
 */
export function marksRefusal(payload: SelectionPayload): string | null {
  if (payload.marksWithheld) {
    return (
      `This selection runs over ${countOf(payload.count.pages, 'page')}. Highlight, Comment and Redact ` +
      `work on ${MARKUP_PAGE_LIMIT} pages or fewer at a time.`
    );
  }
  if (payload.unmarkedPages.length === 0) return null;
  return (
    `Nothing was marked: the words on ${pageList(payload.unmarkedPages)} could not be placed. ` +
    'Select the other pages on their own.'
  );
}

function refuseIfPartial(payload: SelectionPayload): void {
  const reason = marksRefusal(payload);
  if (reason !== null) throw new MarksRefusedError(reason);
}

/**
 * One highlight call per page the selection crosses, all of them inside a
 * single completion so the viewer re-reads the document once. Returns pages
 * marked. Refused before anything is drawn when it could not cover every page.
 */
export async function highlightSelection(
  payload: SelectionPayload,
  deps: SelectionActionDeps
): Promise<number> {
  refuseIfPartial(payload);
  let pages = 0;
  let areas = 0;
  await deps.runOp(payload.docId, 'Highlighting the selection', async () => {
    for (const page of payload.pages) {
      await deps.highlight(payload.docId, { page: page.page, rects: page.quads });
      pages += 1;
      areas += page.quads.length;
    }
    return highlightReceipt(
      areas,
      payload.pages.map((page) => page.page)
    );
  });
  return pages;
}

/**
 * Why Comment cannot be used on this selection, or null when it can. A comment
 * is one highlight on one page, the way every reader stores it; a selection
 * across a page break is two.
 */
export function commentHint(payload: SelectionPayload): string | null {
  if (marksRefusal(payload) !== null) return null;
  return payload.pages.length > 1 ? 'Select within one page to comment.' : null;
}

/** Starts a note tied to the selected words. Returns false when there is nothing to tie it to. */
export function commentOnSelection(payload: SelectionPayload, deps: SelectionActionDeps): boolean {
  const [page] = payload.pages;
  const [first] = page?.quads ?? [];
  if (page === undefined || first === undefined || commentHint(payload) !== null) return false;
  deps.startComment({
    docId: payload.docId,
    page: page.page,
    at: { x: first.x, y: first.y + first.height },
    words: { quads: page.quads, quote: payload.text },
  });
  return true;
}

/** The selection as redaction marks. Returns the number of marks handed over. */
export function redactSelection(payload: SelectionPayload, deps: SelectionActionDeps): number {
  refuseIfPartial(payload);
  const matches: TextMatch[] = payload.pages.map((page) => {
    nextMatchIndex += 1;
    return { page: page.page, text: page.text, index: nextMatchIndex, quads: page.quads };
  });
  const pages = matches.map(({ page }) => page);
  const reason = whyNotMarked(payload.docId, Math.min(...pages), Math.max(...pages));
  if (reason !== null) throw new Error(reason);
  const { readOn } = payload;
  if (readOn === null || !deps.markRedactions(payload.docId, matches, readOn))
    throw new Error(FOUND_BEFORE_CHANGE);
  return matches.reduce((total, match) => total + match.quads.length, 0);
}

/** The real wiring: the clipboard, the stamp channel, the redaction and comments stores. */
export function liveActionDeps(): SelectionActionDeps {
  return {
    writeText: (text) => navigator.clipboard.writeText(text),
    highlight: (docId, options) => window.librarius.stamp.highlight(docId, options),
    markRedactions: (docId, matches, readOn) => {
      const store = useRedactionStore.getState();
      store.forDocument(docId);
      return useRedactionStore.getState().markMatches(matches, readOn);
    },
    startComment: (draft) => {
      // The blue selection would sit on top of the words the comment marks.
      releaseSelection(draft.docId);
      window.getSelection()?.removeAllRanges();
      startDraft(draft);
    },
    runOp: runDocumentOp,
    report: (docId, error) => {
      console.error('That action could not be completed.', error);
      useAppStore.getState().setError(describeError(error), docId);
    },
  };
}
