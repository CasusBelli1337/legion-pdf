/**
 * Alternate text, counted and removed. Reading it is scrub-items-alt.ts; this
 * file compares it with the page and takes it out.
 *
 * Removal deletes the key from the dictionary that holds it, and splices it
 * out of drawing instructions only where the splice can be proved
 * (scrub-items-marked.ts). A stream that cannot be rewritten keeps its
 * entries, and `altTextFindings` run again afterwards still counts them – so
 * nothing is reported gone that is not.
 */

import { PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import type { PDFDocument } from 'pdf-lib';
import { contentStreamsOf, readPageText } from '@core/edit';
import { decoderFor } from '@core/edit/inspect-text';
import { applyStreamEdits, joinStreams } from '@core/edit/remove-text-in-rect';
import { throwIfTooLarge } from '../streams/decode-capped';
import { altEntries, dictionaryEntries, type AltEntry } from './scrub-items-alt';
import { editsRemoving, markedEntries, withoutEntries } from './scrub-items-marked';
import { contentOwners, type ContentOwner } from './scrub-items-owners';

export interface AltTextFindings {
  count: number;
  /** Descriptions and replacement text whose words are not on their page. */
  mismatched: number;
  pages: number[];
}

/** Letters only, compatibility-folded: a drawn "ﬁ" ligature reads as "fi". */
function squeezed(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

/** Invisible text (render modes 3 and 7, an OCR layer) is not what a reader sees. */
async function visibleLetters(document: PDFDocument, page: number): Promise<string> {
  try {
    const text = await readPageText(document, page);
    const decode = decoderFor(text.codecs);
    const shown = text.glyphs.filter((glyph) => glyph.renderMode !== 3 && glyph.renderMode !== 7);
    return squeezed(shown.map(decode).join(''));
  } catch (error) {
    throwIfTooLarge(error);
    // A page that cannot be read shows nothing to match, so its text is flagged.
    return '';
  }
}

async function lettersByPage(
  document: PDFDocument,
  entries: readonly AltEntry[]
): Promise<Map<number, string>> {
  const all = entries.some((entry) => entry.page === null);
  const wanted = all
    ? Array.from({ length: document.getPageCount() }, (_unused, index) => index + 1)
    : [...new Set(entries.map((entry) => entry.page ?? 0))];
  const letters = new Map<number, string>();
  for (const page of wanted) letters.set(page, await visibleLetters(document, page));
  return letters;
}

/** An expansion (/E) is never on the page by design, so it is not compared. */
function isMismatched(entry: AltEntry, letters: ReadonlyMap<number, string>): boolean {
  const needle = squeezed(entry.text);
  if (entry.key === 'E' || needle.length === 0) return false;
  const pages = entry.page === null ? [...letters.values()] : [letters.get(entry.page) ?? ''];
  return !pages.some((page) => page.includes(needle));
}

export async function altTextFindings(document: PDFDocument): Promise<AltTextFindings> {
  const entries = altEntries(document);
  const compared = entries.filter((entry) => entry.key !== 'E');
  const letters = compared.length === 0 ? new Map() : await lettersByPage(document, compared);
  const pages = entries.map((entry) => entry.page).filter((page): page is number => page !== null);
  return {
    count: entries.length,
    mismatched: compared.filter((entry) => isMismatched(entry, letters)).length,
    pages: [...new Set(pages)].sort((first, second) => first - second),
  };
}

function rewritePage(document: PDFDocument, index: number): number {
  const page = document.getPage(index);
  let joined;
  try {
    joined = joinStreams(contentStreamsOf(page, index + 1));
  } catch (error) {
    throwIfTooLarge(error);
    return 0;
  }
  const entries = markedEntries(joined.bytes);
  if (entries.length === 0 || withoutEntries(joined.bytes, entries) === null) return 0;
  applyStreamEdits(page, joined, editsRemoving(entries));
  return entries.length;
}

function rewriteGraphic(document: PDFDocument, owner: ContentOwner): number {
  const { ref, content } = owner;
  const stream = ref === null ? undefined : document.context.lookup(ref);
  if (ref === null || content === null || !(stream instanceof PDFRawStream)) return 0;
  const entries = markedEntries(content);
  const after = entries.length === 0 ? null : withoutEntries(content, entries);
  if (after === null) return 0;
  const dict = stream.dict.clone(document.context);
  dict.delete(PDFName.of('Filter'));
  dict.delete(PDFName.of('DecodeParms'));
  dict.set(PDFName.Length, PDFNumber.of(after.length));
  document.context.assign(ref, PDFRawStream.of(dict, after));
  return entries.length;
}

/** Removes alternate text everywhere it can be proved gone; returns how many entries went. */
export function removeAltText(document: PDFDocument): number {
  let removed = 0;
  for (const entry of dictionaryEntries(document)) {
    entry.holder?.delete(PDFName.of(entry.key));
    removed += 1;
  }
  for (let index = 0; index < document.getPageCount(); index += 1) {
    removed += rewritePage(document, index);
  }
  for (const owner of contentOwners(document)) {
    if (owner.kind === 'graphic') removed += rewriteGraphic(document, owner);
  }
  return removed;
}
