/**
 * Redaction keeps a court form a form (Lane 12's note): the KEPT pages' fields
 * stay fillable, while the redacted page's fields go with it – their values
 * live on only as part of the page picture. Before, the rebuilt document
 * carried no form at all, and every kept field was dead.
 */

import { applyWithFixture as applyRedactions } from '@core/redact/raster.testkit';
import { nodeRenderPort } from '@core/ops/scrub-render.testkit';
import { describe, expect, it } from 'vitest';
import {
  FIELDS,
  PAGE_ONE_FIELDS,
  PAGE_THREE_FIELDS,
  PAGE_TWO_FIELDS,
  VALUES,
  courtFormPdf,
} from '@core/ops/court-form.testkit';
import { fillFormFields } from '@core/ops/fill-form';
import { formFacts, pdfjsFields } from '@core/ops/form-facts.testkit';
import { CLEAN_STRUCTURE, fileStructure, forensicHits } from '@core/ops/scrub-forensics.testkit';
import { fakePageRaster } from './raster.testkit';

async function redactPage(bytes: Uint8Array, page: number) {
  return applyRedactions(
    bytes,
    {
      boxes: [{ id: 'm', page, rect: { x: 60, y: 600, width: 200, height: 40 } }],
      dpi: 72,
      reOcr: false,
      verifyStrings: [],
    },
    {
      render: nodeRenderPort,
      rasterize: () =>
        Promise.resolve(fakePageRaster({ crop: { x: 0, y: 0, width: 612, height: 792 }, dpi: 72 })),
    }
  );
}

describe('redacting one page of a court form', () => {
  it('keeps the other pages fillable and takes the redacted page’s fields away', async () => {
    const outcome = await redactPage(await courtFormPdf(), 2);
    const bytes = outcome.result.bytes;
    const facts = await formFacts(bytes);
    const kept = [...PAGE_ONE_FIELDS, ...PAGE_THREE_FIELDS, FIELDS.shortTitle].sort();
    expect([...facts.fields.keys()].sort()).toEqual(kept);
    expect([...(await pdfjsFields(bytes)).keys()].sort()).toEqual(kept);
    for (const name of PAGE_TWO_FIELDS) expect(facts.fields.has(name), name).toBe(false);
    expect(facts.fields.get(FIELDS.partyName)?.value).toBe(VALUES.partyName);
    expect(forensicHits(bytes, VALUES.county)).toBe(0);
    expect(await fileStructure(bytes)).toEqual(CLEAN_STRUCTURE);

    const filled = await fillFormFields(bytes, {
      values: [{ name: FIELDS.signer, value: 'Avery Q. Lindqvist' }],
    });
    expect((await pdfjsFields(filled.bytes)).get(FIELDS.signer)?.value).toBe('Avery Q. Lindqvist');
  });

  it('says the redacted page’s fields can no longer be filled, and no longer that the form is gone', async () => {
    const outcome = await redactPage(await courtFormPdf(), 2);
    const notCarried = outcome.result.detail.carryOver?.notCarried.join('\n') ?? '';
    expect(notCarried).toMatch(/Form fields on the redacted pages \(\d+\)/);
    expect(notCarried).toContain('the fields on the other pages still can');
    expect(notCarried).not.toContain('The fillable form');
  });
});
