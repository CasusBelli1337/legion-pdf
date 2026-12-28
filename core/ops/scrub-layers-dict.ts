/**
 * Reading the dictionaries optional content is described with, without ever
 * throwing on a wrong type: a hostile or damaged file gets "not there", never
 * an exception half-way through a survey.
 */

import { PDFArray, PDFDict, PDFName, PDFRef } from 'pdf-lib';
import type { PDFContext, PDFObject } from 'pdf-lib';

export function resolve(context: PDFContext, value: PDFObject | undefined): PDFObject | undefined {
  return value instanceof PDFRef ? context.lookup(value) : value;
}

/** A dictionary entry with its reference followed; never throws on a wrong type. */
export function entry(dict: PDFDict | undefined, key: string): PDFObject | undefined {
  return dict === undefined ? undefined : resolve(dict.context, dict.get(PDFName.of(key)));
}

export function dictAt(dict: PDFDict | undefined, key: string): PDFDict | undefined {
  const value = entry(dict, key);
  return value instanceof PDFDict ? value : undefined;
}

export function nameAt(dict: PDFDict | undefined, key: string): string | undefined {
  const value = entry(dict, key);
  return value instanceof PDFName ? value.decodeText() : undefined;
}

/** 'OCG' or 'OCMD' when the value is optional content, '' for anything else. */
export function optionalKind(context: PDFContext, value: PDFObject | undefined): string {
  const target = resolve(context, value);
  if (!(target instanceof PDFDict)) return '';
  const type = nameAt(target, 'Type');
  return type === 'OCG' || type === 'OCMD' ? type : '';
}

/** The references an array holds (through a reference to it, too). */
export function refsIn(context: PDFContext, value: PDFObject | undefined): PDFRef[] {
  const held = resolve(context, value);
  if (!(held instanceof PDFArray)) return [];
  return held.asArray().filter((item): item is PDFRef => item instanceof PDFRef);
}
