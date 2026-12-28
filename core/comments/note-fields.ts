/**
 * Reading one comment annotation into the shape the panel and the summary use:
 * its text, author, dates, where it sits, and the words it is about.
 *
 * The text is /Contents. Acrobat also writes the note as rich text (/RC, a
 * small XHTML body) and keeps /Contents as its plain twin, but not every
 * writer does; when /Contents is missing the rich text is read as plain text.
 */

import { PDFArray, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString } from 'pdf-lib';
import type { PDFObject, PDFDict } from 'pdf-lib';
import type { CommentKind, CommentNote, PdfRect } from '@shared/types';
import { noteIdOf } from './note-entries';
import type { NoteEntry } from './note-entries';

/**
 * The words a comment made on a selection is about, kept on the annotation
 * itself. Not a key any standard defines, so other readers ignore it; it is a
 * text string like /Contents and anything that scans annotation text for a
 * secret must read it too.
 */
export const QUOTE_KEY = 'LegionQuote';

export function textOf(value: PDFObject | undefined): string | null {
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : null;
}

/** A PDF date ("D:20261214153000Z") as ISO 8601, or null when it will not parse. */
export function isoDateOf(value: PDFObject | undefined): string | null {
  if (!(value instanceof PDFString || value instanceof PDFHexString)) return null;
  try {
    const date = value.decodeDate();
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  } catch {
    return null;
  }
}

function numbersOf(value: PDFObject | undefined): number[] {
  if (!(value instanceof PDFArray)) return [];
  return value.asArray().map((item) => (item instanceof PDFNumber ? item.asNumber() : Number.NaN));
}

function boxAround(xs: readonly number[], ys: readonly number[]): PdfRect | null {
  if (![...xs, ...ys].every(Number.isFinite)) return null;
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** /Rect as a box; [llx lly urx ury] in either order. */
export function rectOf(dict: PDFDict): PdfRect {
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = numbersOf(dict.lookup(PDFName.of('Rect')));
  return boxAround([x1, x2], [y1, y2]) ?? { x: 0, y: 0, width: 0, height: 0 };
}

/** One box per quadrilateral in /QuadPoints (eight numbers each), in file order. */
export function quadBoxesOf(dict: PDFDict): PdfRect[] {
  const numbers = numbersOf(dict.lookup(PDFName.of('QuadPoints')));
  const boxes: PdfRect[] = [];
  for (let start = 0; start + 8 <= numbers.length; start += 8) {
    const quad = numbers.slice(start, start + 8);
    const box = boxAround(
      quad.filter((_, index) => index % 2 === 0),
      quad.filter((_, index) => index % 2 === 1)
    );
    if (box !== null) boxes.push(box);
  }
  return boxes;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Acrobat's rich-text body as the plain text a reader would see. */
export function plainOfRichText(xhtml: string): string {
  return xhtml
    .replace(/<\?xml[^>]*\?>/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole: string, name: string) => {
      if (name.startsWith('#')) {
        const code =
          name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
        return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
      }
      return ENTITIES[name.toLowerCase()] ?? whole;
    })
    .trim();
}

function noteTextOf(dict: PDFDict): string {
  const contents = textOf(dict.lookup(PDFName.of('Contents')));
  if (contents !== null && contents !== '') return contents;
  const rich = textOf(dict.lookup(PDFName.of('RC')));
  return rich === null ? (contents ?? '') : plainOfRichText(rich);
}

function piecesOf(dict: PDFDict, kind: CommentKind): PdfRect[] {
  const quads = kind === 'text-markup' ? quadBoxesOf(dict) : [];
  return quads.length > 0 ? quads : [rectOf(dict)];
}

/** Where the comment is: its own lines (or rect), then those of its grouped pieces. */
function boxesOf(entry: NoteEntry): PdfRect[] {
  return [entry.dict, ...entry.group].flatMap((dict) => piecesOf(dict, entry.kind));
}

export function toCommentNote(entry: NoteEntry): CommentNote {
  const { dict, kind, subtype } = entry;
  const lookup = (key: string): PDFObject | undefined => dict.lookup(PDFName.of(key));
  const replyTo = dict.get(PDFName.of('IRT'));
  const boxes = boxesOf(entry);
  const first = kind === 'text-markup' ? boxes[0] : rectOf(dict);
  return {
    id: entry.id,
    page: entry.page,
    at: { x: first?.x ?? 0, y: (first?.y ?? 0) + (first?.height ?? 0) },
    kind,
    subtype,
    boxes,
    text: noteTextOf(dict),
    quote: textOf(lookup(QUOTE_KEY)),
    author: textOf(lookup('T')) ?? '',
    modified: isoDateOf(lookup('M')),
    created: isoDateOf(lookup('CreationDate')),
    replyTo: replyTo instanceof PDFRef ? noteIdOf(replyTo) : null,
    editable: subtype !== 'FreeText',
  };
}
