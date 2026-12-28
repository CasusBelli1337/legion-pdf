/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * The three things a page built by scrub-text-raw.testkit.ts can be asked to
 * prove: its marker is found as hidden and leaves the saved file; its marker
 * is plainly visible and nothing is found or changed; or its marker cannot be
 * judged, is named with a reason, and stays.
 */

import { expect } from 'vitest';
import { extractTextItems } from '@core/ocr/pdfjs-extract.testkit';
import { loadPdf, savePdf } from './pdf-io';
import { forensicHits } from './scrub-forensics.testkit';
import {
  type HiddenTextCounts,
  type HiddenTextScan,
  removeHiddenText,
  scanHiddenText,
} from './scrub-text';
import { KEPT } from './scrub-text-raw.testkit';

const EVERYTHING = { hiddenText: true, outsidePage: true, ocrText: true };
const NOTHING: HiddenTextCounts = { hiddenText: 0, outsidePage: 0, ocrText: 0 };

export async function scanOf(bytes: Uint8Array): Promise<HiddenTextScan> {
  return scanHiddenText(await loadPdf(bytes));
}

export async function removeAll(
  bytes: Uint8Array
): Promise<{ removed: HiddenTextCounts; bytes: Uint8Array }> {
  const document = await loadPdf(bytes);
  const removed = await removeHiddenText(document, EVERYTHING);
  return { removed, bytes: await savePdf(document) };
}

/** What a real reader gets out of page 1: pdf.js, not our own walker. */
async function readerText(bytes: Uint8Array): Promise<string> {
  return (await extractTextItems(bytes, 1)).map((item) => item.str).join(' ');
}

/** Found as hidden, removed, gone from the saved bytes; the kept marker is still read. */
export async function expectGone(bytes: Uint8Array, marker: string): Promise<void> {
  expect(forensicHits(bytes, marker)).toBeGreaterThan(0);
  const scan = await scanOf(bytes);
  expect(scan.hiddenText).toEqual({ count: 1, pages: [1] });
  expect(scan.couldNotCheck).toEqual([]);
  const { removed, bytes: cleaned } = await removeAll(bytes);
  expect(removed).toEqual({ ...NOTHING, hiddenText: 1 });
  expect(forensicHits(cleaned, marker)).toBe(0);
  expect(await readerText(cleaned)).toContain(KEPT);
  expect((await scanOf(cleaned)).hiddenText.count).toBe(0);
}

/** Nothing found, nothing doubted, nothing removed: the marker is still in the saved file. */
export async function expectUntouched(bytes: Uint8Array, marker: string): Promise<void> {
  const scan = await scanOf(bytes);
  expect([scan.hiddenText.count, scan.outsidePage.count, scan.ocrText.count]).toEqual([0, 0, 0]);
  expect(scan.couldNotCheck).toEqual([]);
  const { removed, bytes: after } = await removeAll(bytes);
  expect(removed).toEqual(NOTHING);
  expect(forensicHits(after, marker)).toBeGreaterThan(0);
  expect(await readerText(after)).toContain(KEPT);
}

/** Named on page 1 with a reason matching `reason`; not counted as hidden; left in the file. */
export async function expectDoubt(
  bytes: Uint8Array,
  marker: string,
  reason: RegExp
): Promise<void> {
  const scan = await scanOf(bytes);
  expect(scan.couldNotCheck).toEqual([{ pages: [1], reason: expect.stringMatching(reason) }]);
  expect(scan.hiddenText.count).toBe(0);
  const { removed, bytes: after } = await removeAll(bytes);
  expect(removed).toEqual(NOTHING);
  expect(forensicHits(after, marker)).toBeGreaterThan(0);
}
