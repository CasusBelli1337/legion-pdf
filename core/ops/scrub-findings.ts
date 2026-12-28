/**
 * The "Remove hidden information" checklist, found: every category present in
 * the file with its count, pages and default, in checklist order. Read-only on
 * the caller's side — the document handed in is a throwaway parse, so the
 * counters that work by removing are free to do so.
 */

import type { PDFDocument } from 'pdf-lib';
import type {
  HiddenCategory,
  HiddenFinding,
  UncheckedPages,
  UncheckedPassage,
} from '@shared/types';
import { countAttachments } from './attachments';
import { clearActiveContent } from './scrub-carriers';
import { COMMENT_SUBTYPES, countComments, pageAnnotations } from './scrub-comments';
import { removeHiddenFields } from './scrub-fields';
import { hiddenLayers, uncheckedLayerPages } from './scrub-layers';
import {
  altTextFindings,
  bookmarkCount,
  linkAddressCount,
  pageLabelCount,
  unusedDestinations,
} from './scrub-structure-items';
import { pagesPhrase } from '@shared/page-phrase';
import { UNSEEABLE_LEVELS } from './scrub-render-pixels';
import { scanHiddenText, type HiddenCheck, type HiddenTextScan } from './scrub-text';
import { templateCount } from './scrub-templates';

type Found = Omit<HiddenFinding, 'category'>;

/** Checklist order: what is most often hidden first, choices that are usually kept last. */
const ORDER: readonly HiddenCategory[] = [
  'comments',
  'attachments',
  'scripts',
  'hidden-layers',
  'print-layers',
  'screen-layers',
  'hidden-text',
  'outside-page',
  'hidden-fields',
  'page-templates',
  'unused-destinations',
  'page-labels',
  'ocr-text',
  'bookmarks',
  'alt-text',
  'link-addresses',
];

/** Ticked when the checklist opens, and removed when no checklist was shown at all. */
export const DEFAULT_ON: ReadonlySet<HiddenCategory> = new Set<HiddenCategory>([
  'comments',
  'attachments',
  'scripts',
  'hidden-layers',
  'hidden-text',
  'outside-page',
  'hidden-fields',
  'page-templates',
  'unused-destinations',
  'page-labels',
]);

const PRINT_LAYERS_NOTE =
  'You do not see this on screen, but it is set to appear when the document is printed or exported, and some other PDF readers show it. Whoever receives the file can see it. It stays unless you tick it.';
const SCREEN_LAYERS_NOTE =
  'You see this on screen, but it is set to be left out when the document is printed or exported. It is part of the page, so it stays unless you tick it.';
const OCR_NOTE =
  'This is the invisible text that makes a scanned page searchable. It matches what the picture shows, so it is not hidden information – remove it only if the copy must not be searchable.';
const ALT_NOTE =
  'Descriptions read aloud by screen readers. They can hold words that are not on the page.';

function found(count: number, pages: number[], note?: string): Found | null {
  if (count === 0) return null;
  return note === undefined
    ? { count, pages, defaultOn: false }
    : { count, pages, defaultOn: false, note };
}

/** Said under "Text nobody can see" when some of it is only too faint to see. */
function faintNote(text: HiddenTextScan): string | undefined {
  const { count, pages } = text.faint;
  if (count === 0) return undefined;
  const what = count === 1 ? '1 passage is' : `${count} passages are`;
  return `${what} too faint to see (${pagesPhrase(pages)}): within ${UNSEEABLE_LEVELS} of 255 brightness levels of what is behind ${count === 1 ? 'it' : 'them'}.`;
}

function pagesOf(document: PDFDocument, subtypes: (subtype: string) => boolean): number[] {
  const pages = pageAnnotations(document)
    .filter((entry) => subtypes(entry.subtype))
    .map((entry) => entry.page);
  return [...new Set(pages)].sort((left, right) => left - right);
}

async function altFinding(document: PDFDocument): Promise<Found | null> {
  const alt = await altTextFindings(document);
  const mismatch =
    alt.mismatched > 0
      ? ` ${alt.mismatched} ${alt.mismatched === 1 ? 'does' : 'do'} not match the text on its page – check ${alt.mismatched === 1 ? 'it' : 'them'}.`
      : '';
  return found(alt.count, alt.pages, `${ALT_NOTE}${mismatch}`);
}

/** Every category found, in checklist order, and what could not be checked. */
export interface HiddenFindings {
  findings: HiddenFinding[];
  couldNotCheck: UncheckedPages[];
  passages: UncheckedPassage[];
}

function layersUnchecked(document: PDFDocument): UncheckedPages[] {
  const pages = uncheckedLayerPages(document);
  return pages.length === 0
    ? []
    : [{ pages, reason: 'A layer whose visibility could not be worked out' }];
}

export async function hiddenFindings(
  document: PDFDocument,
  check?: HiddenCheck
): Promise<HiddenFindings> {
  const text = await scanHiddenText(document, check);
  const layers = hiddenLayers(document);
  const commentPages = pagesOf(document, (subtype) => COMMENT_SUBTYPES.has(subtype));
  const rows: [HiddenCategory, Found | null][] = [
    ['comments', found(countComments(document), commentPages)],
    [
      'attachments',
      found(
        countAttachments(document),
        pagesOf(document, (s) => s === 'FileAttachment')
      ),
    ],
    ['hidden-layers', found(layers.count, layers.pages)],
    ['print-layers', found(layers.printOnly.count, layers.printOnly.pages, PRINT_LAYERS_NOTE)],
    ['screen-layers', found(layers.screenOnly.count, layers.screenOnly.pages, SCREEN_LAYERS_NOTE)],
    ['hidden-text', found(text.hiddenText.count, text.hiddenText.pages, faintNote(text))],
    ['outside-page', found(text.outsidePage.count, text.outsidePage.pages)],
    ['ocr-text', found(text.ocrText.count, text.ocrText.pages, OCR_NOTE)],
    ['hidden-fields', found(removeHiddenFields(document), [])],
    ['page-templates', found(templateCount(document), [])],
    ['unused-destinations', found(unusedDestinations(document), [])],
    ['page-labels', found(pageLabelCount(document), [])],
    ['bookmarks', found(bookmarkCount(document), [])],
    ['alt-text', await altFinding(document)],
    [
      'link-addresses',
      found(
        linkAddressCount(document),
        pagesOf(document, (s) => s === 'Link')
      ),
    ],
    // Counted last: counting scripts removes them from this throwaway copy.
    ['scripts', found(clearActiveContent(document), [])],
  ];
  const findings = rows
    .filter((row): row is [HiddenCategory, Found] => row[1] !== null)
    .map(([category, finding]) => ({ category, ...finding, defaultOn: DEFAULT_ON.has(category) }))
    .sort((left, right) => ORDER.indexOf(left.category) - ORDER.indexOf(right.category));
  return {
    findings,
    couldNotCheck: [...text.couldNotCheck, ...layersUnchecked(document)],
    passages: text.passages,
  };
}
