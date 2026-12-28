/**
 * What "Remove hidden information" finds and deliberately LEAVES, in plain
 * English. Each of these is either visible content, part of how the document
 * works, or something only the attorney can judge — so it is reported, never
 * silently deleted, and the receipt never implies it is gone.
 */

import { PDFArray, PDFDict, PDFName } from 'pdf-lib';
import type { PDFDocument } from 'pdf-lib';
import type { HiddenCategory } from '@shared/types';
import { pagesPhrase } from '@shared/page-phrase';
import { pageAnnotations } from './scrub-comments';
import { hiddenLayers } from './scrub-layers';
import type { HiddenTextScan } from './scrub-text';

export { pagesPhrase };

function layersOf(count: number): string {
  return `${count} ${count === 1 ? 'layer' : 'layers'}`;
}

function onPages(pages: readonly number[]): string {
  return pages.length === 0 ? '' : ` on ${pagesPhrase(pages)}`;
}

/**
 * The layers still in the file, by what a reader sees of them: nowhere; only
 * on paper or in another reader; only on screen.
 */
function layerLines(document: PDFDocument): string[] {
  const { count, printOnly, screenOnly } = hiddenLayers(document);
  const one = count === 1;
  return [
    ...(count === 0
      ? []
      : [
          `${layersOf(count)} ${one ? 'is' : 'are'} switched off. What ${one ? 'it holds' : 'they hold'} is not shown, but it is still in the file and can be switched back on.`,
        ]),
    ...(printOnly.count === 0
      ? []
      : [
          `${layersOf(printOnly.count)}${onPages(printOnly.pages)} ${printOnly.count === 1 ? 'does' : 'do'} not show on screen but will show when the document is printed or exported, or in another PDF reader. Whoever receives the file can see what ${printOnly.count === 1 ? 'it holds' : 'they hold'} – look at a printed copy before the file goes out.`,
        ]),
    ...(screenOnly.count === 0
      ? []
      : [
          `${layersOf(screenOnly.count)}${onPages(screenOnly.pages)} ${screenOnly.count === 1 ? 'shows' : 'show'} on screen but ${screenOnly.count === 1 ? 'is' : 'are'} set to be left out when the document is printed or exported.`,
        ]),
  ];
}

function croppedPages(document: PDFDocument): string | null {
  const pages = document
    .getPages()
    .map((page, index) => ({ page, number: index + 1 }))
    .filter(({ page }) => {
      const media = page.getMediaBox();
      const crop = page.getCropBox();
      return crop.width < media.width - 0.5 || crop.height < media.height - 0.5;
    })
    .map(({ number }) => number);
  if (pages.length === 0) return null;
  return `On ${pagesPhrase(pages)} part of the page is cropped out of view. Anything drawn there is still in the file.`;
}

function verb(pages: readonly number[]): string {
  return pages.length === 1 ? 'carries' : 'carry';
}

function upper(phrase: string): string {
  return phrase.replace(/^p/, 'P');
}

/**
 * Text a reader does not see that is still in the file, from the look taken
 * AFTER the removal (with the pages drawn, when they can be): the reading of
 * the file alone would call hidden what drawing showed to be visible.
 */
function unseenText(found: HiddenTextScan): string[] {
  const lines: string[] = [];
  if (found.ocrText.pages.length > 0) {
    lines.push(
      `${upper(pagesPhrase(found.ocrText.pages))} ${verb(found.ocrText.pages)} the searchable text of a scan (text recognition). It was kept.`
    );
  }
  if (found.outsidePage.pages.length > 0) {
    lines.push(
      `${upper(pagesPhrase(found.outsidePage.pages))} ${verb(found.outsidePage.pages)} text or pictures placed outside the visible page. They are still in the file.`
    );
  }
  if (found.hiddenText.pages.length > 0) {
    lines.push(
      `${upper(pagesPhrase(found.hiddenText.pages))} ${verb(found.hiddenText.pages)} text nobody can see (invisible, white, tiny or under a picture). It is still in the file.`
    );
  }
  return lines;
}

function linksAndDestinations(document: PDFDocument): string[] {
  const links = pageAnnotations(document).filter((entry) => entry.subtype === 'Link').length;
  const names = document.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const named =
    document.catalog.has(PDFName.of('Dests')) || names?.has(PDFName.of('Dests')) === true;
  const lines: string[] = [];
  if (links > 0) {
    lines.push(
      `${links} ${links === 1 ? 'link was' : 'links were'} kept, with the web addresses and places they point to.`
    );
  }
  if (named)
    lines.push('Named places in the document (named destinations) were kept, with their names.');
  return lines;
}

function bookmarks(document: PDFDocument): string | null {
  const outlines = document.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  if (outlines?.has(PDFName.of('First')) !== true) return null;
  return 'Bookmarks were kept. Check their titles before the file goes out.';
}

function formFields(document: PDFDocument): string | null {
  const form = document.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  const count = form?.lookupMaybe(PDFName.of('Fields'), PDFArray)?.size() ?? 0;
  if (count === 0) return null;
  return `${count} form ${count === 1 ? 'field was kept with what is typed in it' : 'fields were kept with what is typed in them'}.`;
}

function tags(document: PDFDocument): string | null {
  if (!document.catalog.has(PDFName.of('StructTreeRoot'))) return null;
  return 'The accessibility tags were kept. They describe the visible text and pictures.';
}

/**
 * The last sentence: what a reader sees was not touched. When the attorney
 * asked for text that could not be checked to be removed and the picture
 * changed there, the sentence says so instead of contradicting the line
 * before it.
 */
function visibleUnchanged(hiddenTextRemoved: boolean, changedAtRequest: readonly number[]): string {
  if (changedAtRequest.length > 0) {
    return (
      `Apart from the text you asked to be removed on ${pagesPhrase(changedAtRequest)}, the text ` +
      'and pictures a reader can see were not changed – use Redact to remove words from a page.'
    );
  }
  return hiddenTextRemoved
    ? 'The text and pictures a reader can see were not changed – use Redact to remove words from a page.'
    : 'The text and pictures on the pages were not changed. Words covered with a white box or hidden under a picture are still there – use Redact to remove words from a page.';
}

/**
 * Everything found and left in place, one sentence each, in a fixed order.
 * `after` is the look at the document as it now is; `changedAtRequest` the
 * pages whose picture changed with text removed at the attorney's request.
 */
export function reportLeftInPlace(
  document: PDFDocument,
  removed: ReadonlySet<HiddenCategory>,
  after: HiddenTextScan,
  changedAtRequest: readonly number[] = []
): string[] {
  const findings = [
    ...layerLines(document),
    // Once what lay outside was removed, the crop box no longer hides anything.
    removed.has('outside-page') ? null : croppedPages(document),
    bookmarks(document),
    formFields(document),
    tags(document),
  ].filter((line): line is string => line !== null);
  findings.push(...unseenText(after), ...linksAndDestinations(document));
  findings.push(visibleUnchanged(removed.has('hidden-text'), changedAtRequest));
  return findings;
}
