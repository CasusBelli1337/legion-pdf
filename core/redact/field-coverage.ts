/**
 * A form field that shows a marked term, on a page being redacted, must be
 * under a mark – or nothing is burned.
 *
 * Search reads the page's own text. An answer typed into a form field is not
 * page text, so search does not mark it; but a redacted page becomes a picture
 * of the page WITH its filled-in fields, and the answer would be drawn into
 * that picture in plain sight. With the searchable text layer switched off
 * nothing reads the picture back, and the report said "0 copies left" over a
 * page that still showed the term (release proof, finding F2).
 *
 * The consent text has always promised this refusal: "A form field that shows
 * a term must be marked too: draw a box over it, or the redaction stops and
 * says which field."
 */

import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import type { PdfRect } from '@shared/types';
import { pagesPhrase } from '@shared/page-phrase';
import { normalized } from './carrier-text';

export interface UncoveredField {
  page: number;
  /** The field's name, as a form tool shows it. */
  name: string;
  term: string;
}

/** A field counts as covered when one mark holds this share of its box. */
const COVERED_SHARE = 0.9;
const MAX_PARENTS = 16;

function messageFor(fields: readonly UncoveredField[]): string {
  const [first] = fields;
  const pages = [...new Set(fields.map((field) => field.page))].sort((a, b) => a - b);
  const what =
    fields.length === 1 && first !== undefined
      ? `The form field “${first.name}” on page ${first.page} shows “${first.term}”`
      : `${fields.length} form fields on ${pagesPhrase(pages)} show a term you marked ` +
        `(${fields.map((field) => `“${field.name}”`).join(', ')})`;
  return (
    `${what}, and no mark covers ${fields.length === 1 ? 'it' : 'them'}. Nothing was redacted. ` +
    `Draw a box over ${fields.length === 1 ? 'the whole field' : 'each whole field'}, then apply again.`
  );
}

/** Thrown before anything is burned: a field on a redacted page would show a marked term. */
export class FieldNotCoveredError extends Error {
  readonly code = 'REDACTION_FIELD_NOT_COVERED';
  constructor(readonly fields: readonly UncoveredField[]) {
    super(messageFor(fields));
    this.name = 'FieldNotCoveredError';
  }
}

function textOf(value: PDFObject | undefined): string[] {
  if (value instanceof PDFString || value instanceof PDFHexString) return [value.decodeText()];
  if (value instanceof PDFName) return [value.decodeText()];
  if (value instanceof PDFArray) return value.asArray().flatMap((item) => textOf(item));
  return [];
}

/** The widget's own entry, or the nearest one up its field's parents. */
function inherited(widget: PDFDict, key: string): PDFObject | undefined {
  let node: PDFDict | undefined = widget;
  for (let depth = 0; node !== undefined && depth < MAX_PARENTS; depth += 1) {
    const value = node.lookup(PDFName.of(key));
    if (value !== undefined) return value;
    const parent: PDFObject | undefined = node.lookup(PDFName.of('Parent'));
    node = parent instanceof PDFDict ? parent : undefined;
  }
  return undefined;
}

function nameOf(widget: PDFDict): string {
  const parts: string[] = [];
  let node: PDFDict | undefined = widget;
  for (let depth = 0; node !== undefined && depth < MAX_PARENTS; depth += 1) {
    parts.unshift(...textOf(node.lookup(PDFName.of('T'))));
    const parent: PDFObject | undefined = node.lookup(PDFName.of('Parent'));
    node = parent instanceof PDFDict ? parent : undefined;
  }
  return parts.join('.') || 'unnamed field';
}

function rectOf(widget: PDFDict): PdfRect | null {
  const rect = widget.lookup(PDFName.of('Rect'));
  if (!(rect instanceof PDFArray) || rect.size() !== 4) return null;
  const numbers = rect.asArray().map((item) => (item instanceof PDFNumber ? item.asNumber() : NaN));
  const [x1 = NaN, y1 = NaN, x2 = NaN, y2 = NaN] = numbers;
  if (numbers.some(Number.isNaN)) return null;
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

function shareInside(box: PdfRect, mark: PdfRect): number {
  const width = Math.min(box.x + box.width, mark.x + mark.width) - Math.max(box.x, mark.x);
  const height = Math.min(box.y + box.height, mark.y + mark.height) - Math.max(box.y, mark.y);
  const area = box.width * box.height;
  return area <= 0 || width <= 0 || height <= 0 ? 0 : (width * height) / area;
}

function widgetsOn(document: PDFDocument, page: number): PDFDict[] {
  const annots = document.getPage(page - 1).node.lookup(PDFName.of('Annots'));
  if (!(annots instanceof PDFArray)) return [];
  return Array.from({ length: annots.size() }, (_unused, index) => annots.lookup(index)).filter(
    (annotation): annotation is PDFDict =>
      annotation instanceof PDFDict &&
      annotation.lookup(PDFName.of('Subtype')) === PDFName.of('Widget')
  );
}

/** The fields on the pages being redacted that show a term and lie under no mark. */
export function uncoveredFields(
  document: PDFDocument,
  terms: readonly string[],
  marksByPage: ReadonlyMap<number, readonly PdfRect[]>
): UncoveredField[] {
  const needles = terms.map((term) => ({ term, needle: normalized(term.trim()) }));
  const found: UncoveredField[] = [];
  for (const [page, marks] of marksByPage) {
    for (const widget of widgetsOn(document, page)) {
      const shown = textOf(inherited(widget, 'V')).map(normalized);
      const hit = needles.find(
        ({ needle }) => needle.length > 0 && shown.some((value) => value.includes(needle))
      );
      const box = rectOf(widget);
      if (hit === undefined) continue;
      // A box that cannot be read is treated as uncovered: the answer may be anywhere.
      const covered = box !== null && marks.some((mark) => shareInside(box, mark) >= COVERED_SHARE);
      if (!covered) found.push({ page, name: nameOf(widget), term: hit.term });
    }
  }
  return found;
}

/** Refuses, before anything is burned, when a field would show a marked term in the page picture. */
export function assertFieldsCovered(
  document: PDFDocument,
  terms: readonly string[],
  marksByPage: ReadonlyMap<number, readonly PdfRect[]>
): void {
  const fields = uncoveredFields(document, terms, marksByPage);
  if (fields.length > 0) throw new FieldNotCoveredError(fields);
}
