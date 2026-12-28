/**
 * Finding the comments already in a document: every annotation a person makes
 * to comment, on every page, whoever wrote it (this app, Acrobat, anything
 * else). Popups, links and form fields are not comments; nor are the members
 * of a group (/RT /Group), which a reader shows as part of the comment they
 * name in /IRT.
 *
 * A comment's id is its object number and generation ("12-0"). pdf-lib keeps
 * object numbers when it saves, so the id a comment gets when it is written is
 * the id it is found under after the bytes are re-read – the add ops prove it.
 * The rare one stored inline in /Annots has no object number; it gets a
 * position id ("p3-a2") that holds until that page's annotations change.
 */

import { PDFDict, PDFName, PDFRef } from 'pdf-lib';
import type { PDFDocument, PDFArray } from 'pdf-lib';
import type { CommentKind } from '@shared/types';

export interface NoteEntry {
  id: string;
  /** 1-based page. */
  page: number;
  /** The annotation's reference; null for one stored inline in /Annots. */
  ref: PDFRef | null;
  dict: PDFDict;
  kind: CommentKind;
  subtype: string;
  /** The other pieces of this comment's group (/RT /Group), e.g. a highlight's second line. */
  group: PDFDict[];
}

/** Thrown when an id names no comment in the document – always loud. */
export class CommentNotFoundError extends Error {
  readonly code = 'COMMENT_NOT_FOUND';
  constructor(id: string) {
    super(
      `That comment (${id}) is no longer in this document – it may have been ` +
        'deleted or undone. Nothing was changed.'
    );
    this.name = 'CommentNotFoundError';
  }
}

export function noteIdOf(ref: PDFRef): string {
  return `${ref.objectNumber}-${ref.generationNumber}`;
}

/** The markup annotations a reader lists as comments (PDF 32000-2 §12.5.6.2), by kind. */
const COMMENT_KINDS: Readonly<Record<string, CommentKind>> = {
  Text: 'note',
  Highlight: 'text-markup',
  Underline: 'text-markup',
  StrikeOut: 'text-markup',
  Squiggly: 'text-markup',
  FreeText: 'other',
  Square: 'other',
  Circle: 'other',
  Line: 'other',
  Polygon: 'other',
  PolyLine: 'other',
  Ink: 'other',
  Stamp: 'other',
  Caret: 'other',
  FileAttachment: 'other',
};

export function subtypeOf(dict: PDFDict | undefined): string {
  return dict?.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() ?? '';
}

/** Part of another comment's group: shown, counted and deleted with that comment. */
function isGroupMember(dict: PDFDict): boolean {
  const replyType = dict.lookupMaybe(PDFName.of('RT'), PDFName)?.decodeText();
  return replyType === 'Group' && dict.get(PDFName.of('IRT')) !== undefined;
}

/** Group pieces on a page, by the comment they belong to. */
function groupsOf(annots: PDFArray): Map<PDFRef, PDFDict[]> {
  const groups = new Map<PDFRef, PDFDict[]>();
  for (let index = 0; index < annots.size(); index += 1) {
    const dict = annots.lookupMaybe(index, PDFDict);
    const owner = dict?.get(PDFName.of('IRT'));
    if (dict === undefined || !isGroupMember(dict) || !(owner instanceof PDFRef)) continue;
    groups.set(owner, [...(groups.get(owner) ?? []), dict]);
  }
  return groups;
}

function pageEntries(annots: PDFArray, page: number): NoteEntry[] {
  const entries: NoteEntry[] = [];
  const groups = groupsOf(annots);
  for (let index = 0; index < annots.size(); index += 1) {
    const dict = annots.lookupMaybe(index, PDFDict);
    const subtype = subtypeOf(dict);
    const kind = COMMENT_KINDS[subtype];
    if (dict === undefined || kind === undefined || isGroupMember(dict)) continue;
    const raw = annots.get(index);
    const ref = raw instanceof PDFRef ? raw : null;
    const id = ref === null ? `p${page}-a${index}` : noteIdOf(ref);
    const group = ref === null ? [] : (groups.get(ref) ?? []);
    entries.push({ id, page, ref, dict, kind, subtype, group });
  }
  return entries;
}

/** Every comment in the document, in page order, then in /Annots order. */
export function noteEntries(document: PDFDocument): NoteEntry[] {
  return document.getPages().flatMap((page, index) => {
    const annots = page.node.Annots();
    return annots === undefined ? [] : pageEntries(annots, index + 1);
  });
}

export interface CommentCount {
  /** Every comment a reader lists: notes, highlights and other markup, replies. */
  total: number;
  /** How many of those answer another comment. */
  replies: number;
}

/**
 * The comments still in a document, counted exactly as the Comments panel
 * lists them – for a warning such as "this document still has 12 comments".
 */
export function countComments(document: PDFDocument): CommentCount {
  const entries = noteEntries(document);
  const replies = entries.filter((entry) => entry.dict.get(PDFName.of('IRT')) !== undefined);
  return { total: entries.length, replies: replies.length };
}

export function findNote(document: PDFDocument, id: string): NoteEntry {
  const entry = noteEntries(document).find((candidate) => candidate.id === id);
  if (entry === undefined) throw new CommentNotFoundError(id);
  return entry;
}
