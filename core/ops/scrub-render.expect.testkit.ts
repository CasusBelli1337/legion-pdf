/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * What a one-page fixture is asked to prove once its page can be DRAWN: the
 * thing on it is found hidden, removed, and the page's picture is the same
 * afterwards (checked here a second time, independently of the tool's own
 * proof); or it is visible and nothing is found, doubted or changed; or it is
 * named with a reason and left.
 */

import { expect } from 'vitest';
import { extractTextItems } from '@core/ocr/pdfjs-extract.testkit';
import { contentStreamsOf } from '../edit/page-resources';
import { loadPdf, savePdf } from './pdf-io';
import { forensicHits } from './scrub-forensics.testkit';
import { RenderBook } from './scrub-render-book';
import { difference } from './scrub-render-pixels';
import { nodeRenderPort } from './scrub-render.testkit';
import {
  removeHiddenTextProved,
  scanHiddenText,
  type HiddenCheck,
  type HiddenTextScan,
  type RemovalOutcome,
} from './scrub-text';
import { KEPT } from './scrub-text-raw.testkit';

const DEFAULT_TICKS = { hiddenText: true, outsidePage: true, ocrText: false };

export interface DrawnScrub {
  scan: HiddenTextScan;
  outcome: RemovalOutcome;
  cleaned: Uint8Array;
}

/** The look and the removal as the app runs them, drawing on the Node canvas. */
export async function drawnScrub(bytes: Uint8Array): Promise<DrawnScrub> {
  const document = await loadPdf(bytes);
  const check: HiddenCheck = { book: new RenderBook(), run: { port: nodeRenderPort } };
  const scan = await scanHiddenText(document, check);
  const outcome = await removeHiddenTextProved(document, DEFAULT_TICKS, check);
  return { scan, outcome, cleaned: await savePdf(document) };
}

/** The largest difference, in levels, between page 1 of two files at 300 dpi; throws on any visible one. */
export async function pictureDifference(before: Uint8Array, after: Uint8Array): Promise<number> {
  const [first, second] = await Promise.all([
    nodeRenderPort.open(before),
    nodeRenderPort.open(after),
  ]);
  try {
    const found = difference(
      await first.picture(1, 300, 'all'),
      await second.picture(1, 300, 'all')
    );
    expect(found.count, 'pixels that visibly differ').toBe(0);
    return found.largest;
  } finally {
    await first.close();
    await second.close();
  }
}

async function readerText(bytes: Uint8Array): Promise<string> {
  return (await extractTextItems(bytes, 1)).map((item) => item.str).join(' ');
}

/** The page's own drawing instructions, as text. */
export async function pageContent(bytes: Uint8Array): Promise<string> {
  const document = await loadPdf(bytes);
  return contentStreamsOf(document.getPage(0), 1)
    .map((stream) => Buffer.from(stream.content).toString('latin1'))
    .join('\n');
}

/**
 * Found hidden, removed, proved by the tool's own drawing, gone from the saved
 * bytes – and the page looks the same. `marker` is null for a drawing that has
 * no bytes to look for.
 */
export async function expectHiddenRemoved(
  bytes: Uint8Array,
  marker: string | null,
  found = 1
): Promise<DrawnScrub> {
  if (marker !== null) expect(forensicHits(bytes, marker)).toBeGreaterThan(0);
  const result = await drawnScrub(bytes);
  expect(result.scan.hiddenText).toEqual({ count: found, pages: [1] });
  expect(result.scan.couldNotCheck).toEqual([]);
  expect(result.outcome.removed.hiddenText).toBe(found);
  expect(result.outcome.putBack).toEqual([]);
  expect(result.outcome.proof?.failed).toEqual([]);
  expect(result.outcome.proof?.proved).toEqual([1]);
  if (marker !== null) expect(forensicHits(result.cleaned, marker)).toBe(0);
  expect(await readerText(result.cleaned)).toContain(KEPT);
  await pictureDifference(bytes, result.cleaned);
  return result;
}

/** Nothing found, nothing doubted, nothing changed: a reader sees it, so it stays. */
export async function expectSeenKept(bytes: Uint8Array, marker: string): Promise<void> {
  const { scan, outcome, cleaned } = await drawnScrub(bytes);
  expect([scan.hiddenText.count, scan.outsidePage.count]).toEqual([0, 0]);
  expect(scan.couldNotCheck).toEqual([]);
  expect(outcome.changed).toEqual([]);
  expect(forensicHits(cleaned, marker)).toBeGreaterThan(0);
  expect(await readerText(cleaned)).toContain(marker);
}

/** Named on page 1 with a place to show, for a reason matching `reason`; left in the file. */
export async function expectNamed(
  bytes: Uint8Array,
  marker: string,
  reason: RegExp
): Promise<DrawnScrub> {
  const result = await drawnScrub(bytes);
  expect(result.scan.couldNotCheck).toEqual([
    { pages: [1], reason: expect.stringMatching(reason) },
  ]);
  expect(result.scan.passages.length).toBeGreaterThan(0);
  expect(result.scan.passages[0]).toMatchObject({ page: 1, reason: expect.stringMatching(reason) });
  expect(forensicHits(result.cleaned, marker)).toBeGreaterThan(0);
  return result;
}
