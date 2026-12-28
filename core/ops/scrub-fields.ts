/**
 * Hidden form fields: fields with no box on any page, or whose every box is
 * flagged hidden. They hold values nobody reading the document can see — a prior answer, an
 * internal code, a reviewer's tag — so Remove hidden information takes them
 * out, boxes, values and all. Visible fields keep their values: those are on
 * the page, and the receipt says they were kept.
 */

import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import { pageAnnotations, removeAnnotations } from './scrub-comments';
import { unlinkEverywhere } from './scrub-reachable';

/** /F bit 2 (Hidden) and bit 6 (NoView): the box is never shown on screen. */
const HIDDEN_BITS = 2 | 32;

function isHiddenBox(widget: PDFDict): boolean {
  const flags = widget.lookupMaybe(PDFName.of('F'), PDFNumber)?.asNumber() ?? 0;
  return (flags & HIDDEN_BITS) !== 0;
}

interface Field {
  ref: PDFRef | null;
  dict: PDFDict;
  widgets: PDFDict[];
}

function kidsOf(dict: PDFDict): PDFObject[] {
  return dict.lookupMaybe(PDFName.of('Kids'), PDFArray)?.asArray() ?? [];
}

function kidDicts(document: PDFDocument, dict: PDFDict): PDFDict[] {
  return kidsOf(dict)
    .map((kid) => document.context.lookup(kid))
    .filter((kid): kid is PDFDict => kid instanceof PDFDict);
}

/** A field's boxes: its widget kids, itself when it is merged with one, or none. */
function widgetsOf(dict: PDFDict, kids: readonly PDFDict[]): PDFDict[] {
  if (kids.length > 0) return [...kids];
  const isWidget = dict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() === 'Widget';
  return isWidget ? [dict] : [];
}

function terminalFields(document: PDFDocument): Field[] {
  const form = document.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  const pending: PDFObject[] = form?.lookupMaybe(PDFName.of('Fields'), PDFArray)?.asArray() ?? [];
  const fields: Field[] = [];
  const seen = new Set<PDFDict>();
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const dict = document.context.lookup(next);
    if (!(dict instanceof PDFDict) || seen.has(dict)) continue;
    seen.add(dict);
    const kids = kidDicts(document, dict);
    if (kids.some((kid) => kid.has(PDFName.of('T')))) {
      pending.push(...kidsOf(dict));
      continue;
    }
    fields.push({
      ref: next instanceof PDFRef ? next : null,
      dict,
      widgets: widgetsOf(dict, kids),
    });
  }
  return fields;
}

/** Removes every field whose boxes are all hidden; returns how many went. */
export function removeHiddenFields(document: PDFDocument): number {
  const onPages = new Set(pageAnnotations(document).map((entry) => entry.dict));
  const unseen = (widget: PDFDict): boolean => !onPages.has(widget) || isHiddenBox(widget);
  const hidden = terminalFields(document).filter((field) => field.widgets.every(unseen));
  if (hidden.length === 0) return 0;
  const boxes = new Set(hidden.flatMap((field) => field.widgets));
  removeAnnotations(document, (entry) => boxes.has(entry.dict));
  const refs = hidden.map((field) => field.ref).filter((ref): ref is PDFRef => ref !== null);
  unlinkEverywhere(document.context, refs);
  return hidden.length;
}
