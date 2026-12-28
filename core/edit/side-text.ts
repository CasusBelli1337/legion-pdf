/**
 * The copies of a line's words that are not glyphs.
 *
 * A tagged PDF can say what a line reads as in three more places than the
 * glyphs themselves: inline in the content stream (`/Span <</ActualText …>>
 * BDC`), in a property list the page's resources hold by name (`/Span /MC0
 * BDC`), and on the structure element that owns the line (structure-text.ts).
 * Rewriting or deleting the glyphs and leaving those alone leaves the old
 * sentence in the file for a screen reader, a text export or an opponent's
 * forensic tool. So every edit that removes a glyph comes through here, and
 * the copies around that glyph go with it.
 *
 * The rule is the conservative one: a sequence that lost a glyph loses its
 * replacement text, as does every sequence around it, and an empty sequence
 * inside it (some writers hang the words on a sequence that draws nothing).
 */

import { PDFDict, PDFName, PDFNumber } from 'pdf-lib';
import type { PDFDocument, PDFPage } from 'pdf-lib';
import { PRODUCT_NAME } from '@shared/product';
import { REPLACEMENT_KEYS, markedSequences, type MarkedSequence } from './marked-content';
import type { ShowEdit } from './rewrite-shows';
import { clearStructureText, type Replacement } from './structure-text';

/** Tagging around the edited words that cannot be read, so cannot be proved clean. */
export class UnreadableTagsError extends Error {
  override name = 'UnreadableTagsError';
}

export interface SideTextReport {
  /** Replacement strings deleted: from the page's content, its property lists and the tag tree. */
  removed: number;
  /** Tag-tree strings that said exactly the old words and now say the new ones. */
  updated: number;
  /** Inline replacement strings the page's content must still carry after the edit. */
  inlineLeft: number;
}

export interface SideTextResult {
  /** Rewrites of the content stream, to be applied with the edits that remove the glyphs. */
  edits: ShowEdit[];
  report: SideTextReport;
}

const within = (inner: MarkedSequence, outer: MarkedSequence): boolean =>
  inner !== outer && inner.bodyStart >= outer.bodyStart && inner.bodyEnd <= outer.bodyEnd;

/** The sequences that lost a glyph, and the empty ones inside them. */
function staleSequences(
  sequences: readonly MarkedSequence[],
  edits: readonly ShowEdit[]
): { touched: MarkedSequence[]; hollow: MarkedSequence[] } {
  const removals = edits.filter((edit) => edit.glyphsRemoved > 0);
  const touched = sequences.filter((sequence) =>
    removals.some((edit) => edit.start >= sequence.bodyStart && edit.start < sequence.bodyEnd)
  );
  const hollow = sequences.filter(
    (sequence) => !sequence.draws && touched.some((outer) => within(sequence, outer))
  );
  return { touched, hollow };
}

/** The property list a `BDC` names, from the page's (possibly inherited) resources. */
function namedList(page: PDFPage, name: string): PDFDict | undefined {
  const lists = page.node.Resources()?.lookup(PDFName.of('Properties'));
  const list = lists instanceof PDFDict ? lists.lookup(PDFName.of(name)) : undefined;
  return list instanceof PDFDict ? list : undefined;
}

/**
 * Deletes the replacement text of a named list. The list itself is changed, so
 * any other sequence sharing it loses the same strings: they described content
 * that is no longer what the page shows.
 */
function clearNamedList(list: PDFDict): number {
  let removed = 0;
  for (const name of REPLACEMENT_KEYS) {
    const key = PDFName.of(name);
    if (!list.has(key)) continue;
    list.delete(key);
    removed += 1;
  }
  return removed;
}

function mcidOf(sequence: MarkedSequence, list: PDFDict | undefined): number | null {
  if (sequence.mcid !== null) return sequence.mcid;
  const mcid = list?.lookup(PDFName.of('MCID'));
  return mcid instanceof PDFNumber ? mcid.asNumber() : null;
}

function refuseUnread(sequences: readonly MarkedSequence[]): void {
  if (!sequences.some((sequence) => sequence.unread)) return;
  throw new UnreadableTagsError(
    `The text here carries accessibility tags that ${PRODUCT_NAME} cannot read, so it cannot ` +
      'be sure the old words would leave the file. Nothing was changed. Use Redact to remove ' +
      'the words for good.'
  );
}

/**
 * Clears every non-glyph copy of the words `edits` remove from one page.
 * `content` is the page's joined content, in the offsets the edits use. The
 * tag tree and named property lists are changed here; the content-stream
 * rewrites come back for the caller to apply with its own.
 */
export function clearSideText(
  document: PDFDocument,
  page: PDFPage,
  content: Uint8Array,
  edits: readonly ShowEdit[],
  replacement?: Replacement
): SideTextResult {
  const sequences = markedSequences(content);
  const inlineBefore = sequences.reduce((total, each) => total + each.replacementText.length, 0);
  const { touched, hollow } = staleSequences(sequences, edits);
  refuseUnread(touched);
  const mcids = new Set<number>();
  const lists = new Set<PDFDict>();
  for (const sequence of [...touched, ...hollow]) {
    const list = sequence.property === null ? undefined : namedList(page, sequence.property);
    if (list !== undefined) lists.add(list);
    const mcid = touched.includes(sequence) ? mcidOf(sequence, list) : null;
    if (mcid !== null) mcids.add(mcid);
  }
  const ranges = [...new Set([...touched, ...hollow])].flatMap((each) => each.replacementText);
  const named = [...lists].reduce((total, list) => total + clearNamedList(list), 0);
  const structure = clearStructureText(document, page, mcids, replacement);
  return {
    // A space, not nothing: the entries either side must not be glued into one token.
    edits: ranges.map(({ start, end }) => ({
      start,
      end,
      text: ' ',
      glyphsRemoved: 0,
      bytesRemoved: 0,
    })),
    report: {
      removed: ranges.length + named + structure.removed,
      updated: structure.updated,
      inlineLeft: inlineBefore - ranges.length,
    },
  };
}

/** What the attorney is told, or nothing when the words had no such copies. */
export function sideTextNotes(report: SideTextReport): string[] {
  const notes: string[] = [];
  if (report.removed > 0) {
    notes.push(
      'These words also had replacement or alternate text stored for screen readers and ' +
        'copying, which still said the old words. It was removed.'
    );
  }
  if (report.updated > 0) {
    notes.push(
      'The replacement text stored for screen readers and copying said exactly the old words, ' +
        'so it now says the new ones.'
    );
  }
  return notes;
}
