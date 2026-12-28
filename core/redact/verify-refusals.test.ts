/**
 * What the verifier refuses to certify: a rebuilt page that still draws text, a
 * run it was given nothing to check, an empty document, a page that does not
 * exist, and a receipt whose `verified` flag disagrees with its own failure
 * lists. The term counts themselves are in verify.test.ts.
 */

import { describe, expect, it } from 'vitest';
import { makeTestPdf } from '@core/ops/test-fixtures';
import { RedactionNotVerifiedError } from './types';
import { assertVerified, verifyRedaction } from './verify';
import { mustBeAbsent, SECRET, SURVIVOR } from './verify.testkit';

describe('verifyRedaction', () => {
  it('fails when a page that should be an image still draws text', async () => {
    const source = await makeTestPdf({ pages: [{ label: SURVIVOR }] });
    const result = await verifyRedaction({
      bytes: source,
      targets: [],
      pagesRebuilt: [1],
      expectNoTextOnRebuiltPages: true,
      instancesDestroyed: 1,
    });
    expect(result.verified).toBe(false);
    // A page that was not really rebuilt is its OWN failure, never smuggled
    // into survivingStrings as a sentence.
    expect(result.pagesStillCarryingText).toEqual([1]);
    expect(result.survivingStrings).toEqual([]);
    expect(() => assertVerified(result)).toThrow(RedactionNotVerifiedError);
  });

  it('names the page in the loud failure', async () => {
    const source = await makeTestPdf({ pages: [{ label: SURVIVOR }, { label: SURVIVOR }] });
    const result = await verifyRedaction({
      bytes: source,
      targets: [],
      pagesRebuilt: [1, 2],
      expectNoTextOnRebuiltPages: true,
      instancesDestroyed: 2,
    });
    expect(result.pagesStillCarryingText).toEqual([1, 2]);
    expect(() => assertVerified(result)).toThrow(/pages 1, 2 still draw text/);
  });

  it('refuses to certify a redaction it was given nothing to check', async () => {
    const source = await makeTestPdf({ pages: [{ label: SURVIVOR }] });
    await expect(
      verifyRedaction({
        bytes: source,
        targets: [],
        pagesRebuilt: [],
        expectNoTextOnRebuiltPages: true,
        instancesDestroyed: 0,
      })
    ).rejects.toThrow(/refusing to certify a redaction it did not check/);
  });

  it('refuses to certify an empty document', async () => {
    await expect(
      verifyRedaction({
        bytes: new Uint8Array(0),
        targets: mustBeAbsent(SECRET),
        pagesRebuilt: [1],
        expectNoTextOnRebuiltPages: true,
        instancesDestroyed: 1,
      })
    ).rejects.toThrow(/empty document/);
  });

  it('refuses a claim that a page outside the document was rebuilt', async () => {
    const source = await makeTestPdf({ pages: [{ label: SURVIVOR }] });
    await expect(
      verifyRedaction({
        bytes: source,
        targets: mustBeAbsent(SECRET),
        pagesRebuilt: [7],
        expectNoTextOnRebuiltPages: true,
        instancesDestroyed: 1,
      })
    ).rejects.toThrow(RangeError);
  });
});

describe('assertVerified', () => {
  const RECEIPT = {
    verified: true,
    pagesRebuilt: [1],
    instancesDestroyed: 1,
    survivingStrings: [],
    terms: [],
  };

  it('passes a clean receipt straight through', () => {
    expect(() => assertVerified(RECEIPT)).not.toThrow();
  });

  it('passes a receipt that reports unmarked copies still in the document', () => {
    expect(() =>
      assertVerified({
        ...RECEIPT,
        terms: [{ text: SECRET, before: 5, remaining: 3, marked: 2 }],
      })
    ).not.toThrow();
  });

  it('names the failure as the MARKED copies surviving, never the term itself', () => {
    expect(() =>
      assertVerified({ ...RECEIPT, verified: false, survivingStrings: [SECRET] })
    ).toThrow(/the marked copies of 1 term are still readable/);
  });

  // `verified` is one flag over two failure lists. Trusting it alone is how a
  // receipt that says "true" beside a non-empty failure list ships a leak.
  it('refuses a receipt that claims success beside surviving text', () => {
    expect(() =>
      assertVerified({ ...RECEIPT, survivingStrings: [SECRET], pagesStillCarryingText: [] })
    ).toThrow(RedactionNotVerifiedError);
  });

  it('refuses a receipt that claims success beside a page still drawing text', () => {
    expect(() => assertVerified({ ...RECEIPT, pagesStillCarryingText: [1] })).toThrow(
      /page 1 still draws text/
    );
  });

  it('reports both failure kinds together when both happened', () => {
    expect(() =>
      assertVerified({
        ...RECEIPT,
        verified: false,
        pagesRebuilt: [1, 2],
        instancesDestroyed: 2,
        survivingStrings: [SECRET],
        pagesStillCarryingText: [2],
      })
    ).toThrow(/still readable and page 2 still draws text/);
  });
});
