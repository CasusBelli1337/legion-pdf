/**
 * The decision at the heart of highlight mode, kept free of the DOM and of
 * pdfjs so it is unit tested: given the selection the attorney just finished,
 * highlight it — or do nothing when there is nothing on a page to mark.
 */

import type { SelectionPayload } from '../select-copy/engine';

/** The slice of a DOM Selection this needs — what tests hand in instead. */
export interface SelectionLike {
  readonly isCollapsed: boolean;
  toString(): string;
  removeAllRanges(): void;
}

export interface HighlightModeDeps {
  /** The current selection, or null when it does not sit on a page. */
  read(): SelectionLike | null;
  /**
   * The selection as the viewer holds it: two positions in the document. A
   * drag that ran past the pages on screen is only PARTLY in the browser's
   * selection, and a highlight made from that marked part of it without a word.
   * Null when the viewer holds none, and then the browser's selection is read.
   */
  held(): unknown;
  payloadOf(selection: unknown): Promise<SelectionPayload | null>;
  /** Why the whole selection cannot be marked, in a sentence, or null when it can. */
  refusal(payload: SelectionPayload): string | null;
  /** Tells the attorney nothing was highlighted, and why. */
  refuse(reason: string): void;
  highlight(payload: SelectionPayload): Promise<unknown>;
}

const NOTHING_TO_MARK = 'Nothing was highlighted: the selection holds no text.';

function hasWords(selection: SelectionLike | null): selection is SelectionLike {
  return selection !== null && !selection.isCollapsed && selection.toString().trim() !== '';
}

/** What to mark, or why not. `quiet` is a click that selected nothing worth a word. */
type Reading = { payload: SelectionPayload } | { refused: string } | { quiet: true };

async function readSelection(deps: HighlightModeDeps): Promise<Reading> {
  const selection = deps.read();
  const held = deps.held() ?? null;
  // A drag that ended off the page leaves the browser with nothing on a page; the viewer still holds it.
  if (held === null && !hasWords(selection)) return { quiet: true };
  const payload = await deps.payloadOf(held ?? selection);
  // A plain click on a picture says nothing; a selection that was made and cannot be marked does.
  if (payload === null) return held === null ? { quiet: true } : { refused: NOTHING_TO_MARK };
  const reason = deps.refusal(payload);
  if (reason !== null) return { refused: reason };
  return payload.pages.length === 0 ? { quiet: true } : { payload };
}

/**
 * Highlights whatever the attorney just finished selecting – all of it, or
 * none of it with the reason said. Resolves true when a highlight was made,
 * false when there was nothing on a page to mark or the mark was refused.
 */
export async function highlightFinishedSelection(deps: HighlightModeDeps): Promise<boolean> {
  const reading = await readSelection(deps);
  if ('refused' in reading) deps.refuse(reading.refused);
  if (!('payload' in reading)) return false;
  // Cleared before the op runs, so the blue selection never sits on top of the
  // new yellow and the next drag starts clean.
  deps.read()?.removeAllRanges();
  await deps.highlight(reading.payload);
  return true;
}
