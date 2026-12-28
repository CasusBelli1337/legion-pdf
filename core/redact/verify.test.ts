/**
 * The term counts behind a verified redaction: what the source held, what the
 * attorney marked, and what is left. What the verifier refuses outright (a page
 * still drawing text, nothing to check, a receipt that contradicts itself) is in
 * verify-refusals.test.ts.
 */

import { describe, expect, it } from 'vitest';
import { makeTestPdf } from '@core/ops/test-fixtures';
import { rebuildWithImagePages } from './image-pages';
import { fakePageRaster } from './raster.testkit';
import { RedactionNotVerifiedError } from './types';
import { assertVerified, censusOf, verifyRedaction } from './verify';
import type { VerifyTarget } from './verify';
import { mustBeAbsent, SECRET, SURVIVOR } from './verify.testkit';

function raster(page: number, width = 200, height = 300) {
  const built = fakePageRaster({ crop: { x: 0, y: 0, width, height }, dpi: 72 });
  return { page, png: built.png, widthPx: built.widthPx, heightPx: built.heightPx };
}

/** The census the real pipeline builds: what the source held, what was marked. */
function marked(source: Uint8Array, text: string, instances: number): Promise<VerifyTarget[]> {
  return censusOf(source, [text], new Map([[text.toLowerCase(), instances]]));
}

/** The secret sits on BOTH pages, so redacting one leaves an unmarked copy. */
async function secretOnBothPages(): Promise<Uint8Array> {
  return makeTestPdf({
    pages: [
      { label: SECRET, width: 200, height: 300 },
      { label: SECRET, width: 200, height: 300 },
    ],
  });
}

describe('censusOf', () => {
  it('counts what the source held and how much of it was marked', async () => {
    const source = await secretOnBothPages();
    expect(await marked(source, SECRET, 1)).toEqual([
      { text: SECRET, occurrencesBefore: 2, markedInstances: 1 },
    ]);
  });

  it('matches the marked count case-insensitively, as the store keys it', async () => {
    const source = await secretOnBothPages();
    const targets = await censusOf(source, [SECRET], new Map([['ssn 545-45-6789', 2]]));
    expect(targets[0]?.markedInstances).toBe(2);
  });

  it('reports zero marked instances for a term the caller only listed', async () => {
    const source = await secretOnBothPages();
    expect((await censusOf(source, [SECRET], new Map()))[0]?.markedInstances).toBe(0);
  });
});

describe('verifyRedaction', () => {
  it('certifies a document whose marked page really was rebuilt', async () => {
    const source = await makeTestPdf({
      pages: [{ label: SECRET, width: 200, height: 300 }, { label: SURVIVOR }],
    });
    const rebuilt = await rebuildWithImagePages(source, [raster(1)], {
      needles: [SECRET],
      marksByPage: new Map(),
      keepQuotingComments: false,
    });
    const result = await verifyRedaction({
      bytes: rebuilt.bytes,
      targets: await marked(source, SECRET, 1),
      pagesRebuilt: [1],
      expectNoTextOnRebuiltPages: true,
      instancesDestroyed: 1,
    });
    expect(result).toEqual({
      verified: true,
      pagesRebuilt: [1],
      instancesDestroyed: 1,
      survivingStrings: [],
      pagesStillCarryingText: [],
      carriers: [],
      terms: [{ text: SECRET, before: 1, remaining: 0, marked: 1 }],
    });
  });

  /**
   * QA F-1, the bug this file exists to keep fixed. Marking ONE instance of a
   * term that appears twice is a complete, correct redaction: the attorney
   * asked for that copy and got it. Failing the run over the copy on page 2
   * told them their marked text had survived, which was never true.
   */
  it('SUCCEEDS when one of two instances was marked, and counts the one left standing', async () => {
    const source = await secretOnBothPages();
    const rebuilt = await rebuildWithImagePages(source, [raster(1)], {
      needles: [SECRET],
      marksByPage: new Map(),
      keepQuotingComments: false,
    });
    const result = await verifyRedaction({
      bytes: rebuilt.bytes,
      targets: await marked(source, SECRET, 1),
      pagesRebuilt: [1],
      expectNoTextOnRebuiltPages: true,
      instancesDestroyed: 1,
    });
    expect(result.verified).toBe(true);
    expect(result.survivingStrings).toEqual([]);
    expect(result.terms).toEqual([{ text: SECRET, before: 2, remaining: 1, marked: 1 }]);
    expect(() => assertVerified(result)).not.toThrow();
  });

  it('still demands total absence when every instance was marked', async () => {
    const source = await secretOnBothPages();
    const rebuilt = await rebuildWithImagePages(source, [raster(1), raster(2)], {
      needles: [SECRET],
      marksByPage: new Map(),
      keepQuotingComments: false,
    });
    const result = await verifyRedaction({
      bytes: rebuilt.bytes,
      targets: await marked(source, SECRET, 2),
      pagesRebuilt: [1, 2],
      expectNoTextOnRebuiltPages: true,
      instancesDestroyed: 2,
    });
    expect(result.verified).toBe(true);
    expect(result.terms).toEqual([{ text: SECRET, before: 2, remaining: 0, marked: 2 }]);
  });

  /**
   * The genuine survivor: two instances marked, only one destroyed. This is the
   * failure the whole feature exists to catch, and instance scoping must not
   * soften it — one copy the attorney marked is still readable.
   */
  it('FAILS LOUDLY when a marked instance was left readable', async () => {
    const source = await secretOnBothPages();
    const rebuilt = await rebuildWithImagePages(source, [raster(1)], {
      needles: [SECRET],
      marksByPage: new Map(),
      keepQuotingComments: false,
    });
    const result = await verifyRedaction({
      bytes: rebuilt.bytes,
      targets: await marked(source, SECRET, 2),
      pagesRebuilt: [1],
      expectNoTextOnRebuiltPages: true,
      instancesDestroyed: 2,
    });
    expect(result.verified).toBe(false);
    expect(result.survivingStrings).toEqual([SECRET]);
    expect(result.terms).toEqual([{ text: SECRET, before: 2, remaining: 1, marked: 2 }]);
    expect(() => assertVerified(result)).toThrow(RedactionNotVerifiedError);
  });

  it('fails a term nobody marked but the caller asked to prove absent', async () => {
    const source = await makeTestPdf({ pages: [{ label: SECRET, width: 200, height: 300 }] });
    const result = await verifyRedaction({
      bytes: source,
      targets: mustBeAbsent(SECRET),
      pagesRebuilt: [],
      expectNoTextOnRebuiltPages: false,
      instancesDestroyed: 0,
    });
    expect(result.verified).toBe(false);
    expect(result.survivingStrings).toEqual([SECRET]);
  });

  it('counts a marked term stored as UTF-16BE hex in a bookmark title', async () => {
    const source = await makeTestPdf({
      pages: [{ label: 'PUBLIC', width: 200, height: 300 }],
      bookmarks: [{ title: `Account ${SECRET}`, page: 1, children: [] }],
    });
    const targets = await marked(source, SECRET, 1);
    expect(targets[0]?.occurrencesBefore).toBe(1);
    const rebuilt = await rebuildWithImagePages(source, [raster(1)], {
      needles: [SECRET],
      marksByPage: new Map(),
      keepQuotingComments: false,
    });
    const result = await verifyRedaction({
      bytes: rebuilt.bytes,
      targets,
      pagesRebuilt: [1],
      expectNoTextOnRebuiltPages: true,
      instancesDestroyed: 1,
    });
    expect(result.verified).toBe(true);
    expect(result.terms).toEqual([{ text: SECRET, before: 1, remaining: 0, marked: 1 }]);
  });

  it('counts a marked term stored in the document information dictionary', async () => {
    const source = await makeTestPdf({
      pages: [{ label: 'PUBLIC', width: 200, height: 300 }],
      info: { Author: SECRET },
    });
    const targets = await marked(source, SECRET, 1);
    expect(targets[0]?.occurrencesBefore).toBe(1);
    const rebuilt = await rebuildWithImagePages(source, [raster(1)], {
      needles: [SECRET],
      marksByPage: new Map(),
      keepQuotingComments: false,
    });
    const result = await verifyRedaction({
      bytes: rebuilt.bytes,
      targets,
      pagesRebuilt: [1],
      expectNoTextOnRebuiltPages: true,
      instancesDestroyed: 1,
    });
    expect(result.verified).toBe(true);
  });

  /**
   * The re-OCR pass runs with the page-silence gate switched off, because a
   * text layer was deliberately written back on. The count check is what carries
   * it: a marked copy that came back through OCR never disappeared.
   */
  it('catches a marked copy resurrected by re-OCR, with page silence switched off', async () => {
    const source = await secretOnBothPages();
    const result = await verifyRedaction({
      bytes: source,
      targets: await marked(source, SECRET, 1),
      pagesRebuilt: [1],
      expectNoTextOnRebuiltPages: false,
      instancesDestroyed: 1,
    });
    expect(result.verified).toBe(false);
    expect(result.survivingStrings).toEqual([SECRET]);
    expect(result.terms).toEqual([{ text: SECRET, before: 2, remaining: 2, marked: 1 }]);
  });

  it('passes the re-OCR pass when only the unmarked copy came back', async () => {
    const source = await secretOnBothPages();
    const rebuilt = await rebuildWithImagePages(source, [raster(1)], {
      needles: [SECRET],
      marksByPage: new Map(),
      keepQuotingComments: false,
    });
    const result = await verifyRedaction({
      bytes: rebuilt.bytes,
      targets: await marked(source, SECRET, 1),
      pagesRebuilt: [1],
      expectNoTextOnRebuiltPages: false,
      instancesDestroyed: 1,
    });
    expect(result.verified).toBe(true);
    expect(result.terms).toEqual([{ text: SECRET, before: 2, remaining: 1, marked: 1 }]);
  });

  it('reports every failing term rather than stopping at the first', async () => {
    const source = await makeTestPdf({
      pages: [{ label: `${SECRET} and ACCT-99887766`, width: 400, height: 300 }],
    });
    const result = await verifyRedaction({
      bytes: source,
      targets: [...mustBeAbsent(SECRET), ...mustBeAbsent('ACCT-99887766')],
      pagesRebuilt: [],
      expectNoTextOnRebuiltPages: true,
      instancesDestroyed: 0,
    });
    expect(result.survivingStrings).toEqual([SECRET, 'ACCT-99887766']);
  });
});
