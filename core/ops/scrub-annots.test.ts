/**
 * Form answers on a removed page must not survive in the file. Each case is a
 * real rebuild (copyPages of the kept pages, as delete/extract/split do), then
 * the cut, then the real save, then a forensic search of the bytes. Each also
 * proves first that, without the cut, the answer really was still there.
 */

import { PDFArray, PDFHexString, PDFName } from 'pdf-lib';
import type { PDFDict, PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  BARE_VALUE,
  CALC_VALUE,
  MERGED_VALUE,
  NAME_VALUE,
  NAMED_STATE,
  PLAIN_OPTION,
  RADIO_OPTION,
  SECOND_BOX,
  SHARED_DEFAULT,
  SHARED_VALUE,
  SSN_VALUE,
  plantCalculation,
  plantMergedFields,
  plantNamedStateRadio,
  plantNestedFields,
  plantRadio,
  plantSharedField,
} from './scrub-annots-forms.testkit';
import {
  annotsOf,
  dictAt,
  entry,
  firstAnnot,
  keepPages,
  keepPagesUncut,
  reopen,
  sizeAt,
  textAt,
  threePages,
} from './scrub-annots-rebuild.testkit';
import { forensicHits } from './scrub-forensics.testkit';

/** The field a page's first box belongs to (one level up). */
function fieldOfFirstBox(document: PDFDocument, page: number): PDFDict {
  return dictAt(document, firstAnnot(document, page), 'Parent');
}

describe('a field with boxes on two pages', () => {
  it('keeps its answer when one of its pages stays, and loses the other box', async () => {
    const source = await threePages(plantSharedField);
    expect(forensicHits(await keepPagesUncut(source, [1]), SECOND_BOX)).toBeGreaterThan(0);

    const { bytes, cut } = await keepPages(source, [1]);
    expect(cut).toEqual({ annotationsCut: 1, fieldsDropped: 0 });
    expect(forensicHits(bytes, SECOND_BOX)).toBe(0);
    expect(forensicHits(bytes, SHARED_VALUE)).toBeGreaterThan(0);
    const document = await reopen(bytes);
    const field = fieldOfFirstBox(document, 1);
    expect(textAt(document, field, 'V')).toBe(SHARED_VALUE);
    expect(sizeAt(document, field, 'Kids')).toBe(1);
    const appearance = dictAt(document, firstAnnot(document, 1), 'AP');
    expect(appearance.has(PDFName.of('N'))).toBe(true);
  });

  it('goes whole – value, default and appearances – when neither page stays', async () => {
    const source = await threePages(plantSharedField);
    const leaked = await keepPagesUncut(source, [3]);
    expect(forensicHits(leaked, SHARED_VALUE)).toBeGreaterThan(0);

    const { bytes, cut } = await keepPages(source, [3]);
    expect(cut).toEqual({ annotationsCut: 2, fieldsDropped: 1 });
    for (const marker of [SHARED_VALUE, SHARED_DEFAULT, SECOND_BOX]) {
      expect(forensicHits(bytes, marker)).toBe(0);
    }
    const document = await reopen(bytes);
    const clear = dictAt(document, firstAnnot(document, 1), 'A');
    expect(textAt(document, clear, 'S')).toBe('ResetForm');
    expect(sizeAt(document, clear, 'Fields')).toBe(0);
  });
});

describe('a parent field with kids on different pages', () => {
  it('drops the kid whose box was on the removed page and keeps the parent', async () => {
    const source = await threePages(plantNestedFields);
    expect(forensicHits(await keepPagesUncut(source, [1]), NAME_VALUE)).toBeGreaterThan(0);

    const { bytes, cut } = await keepPages(source, [1]);
    expect(cut).toEqual({ annotationsCut: 1, fieldsDropped: 1 });
    expect(forensicHits(bytes, NAME_VALUE)).toBe(0);
    expect(forensicHits(bytes, SSN_VALUE)).toBeGreaterThan(0);
    const document = await reopen(bytes);
    const ssn = fieldOfFirstBox(document, 1);
    const client = dictAt(document, ssn, 'Parent');
    expect(textAt(document, ssn, 'T')).toBe('ssn');
    expect(textAt(document, client, 'T')).toBe('client');
    expect(sizeAt(document, client, 'Kids')).toBe(1);
  });

  it('works the other way round too', async () => {
    const { bytes } = await keepPages(await threePages(plantNestedFields), [2]);
    expect(forensicHits(bytes, SSN_VALUE)).toBe(0);
    expect(forensicHits(bytes, NAME_VALUE)).toBeGreaterThan(0);
  });
});

describe('a radio group split across pages', () => {
  it('loses the removed option and the answer ticked there', async () => {
    const source = await threePages(plantRadio(RADIO_OPTION));
    expect(forensicHits(await keepPagesUncut(source, [1]), RADIO_OPTION)).toBeGreaterThan(0);

    const { bytes, cut } = await keepPages(source, [1]);
    expect(cut).toEqual({ annotationsCut: 1, fieldsDropped: 0 });
    expect(forensicHits(bytes, RADIO_OPTION)).toBe(0);
    const document = await reopen(bytes);
    const group = fieldOfFirstBox(document, 1);
    expect(sizeAt(document, group, 'Kids')).toBe(1);
    expect(sizeAt(document, group, 'Opt')).toBe(1);
    expect(textAt(document, group, 'V')).toBe('Off');
  });

  it('keeps an answer ticked on a kept page, options still in step with the boxes', async () => {
    const plain = await keepPages(await threePages(plantRadio(PLAIN_OPTION)), [1]);
    const first = await reopen(plain.bytes);
    expect(textAt(first, fieldOfFirstBox(first, 1), 'V')).toBe('0');

    const second = await keepPages(await threePages(plantRadio(RADIO_OPTION)), [2]);
    const document = await reopen(second.bytes);
    const group = fieldOfFirstBox(document, 1);
    const options = entry(document, group, 'Opt');
    expect(textAt(document, group, 'V')).toBe('1');
    expect(options instanceof PDFArray ? options.lookup(0, PDFHexString).decodeText() : '').toBe(
      RADIO_OPTION
    );
    expect(sizeAt(document, group, 'Opt')).toBe(1);
    expect(forensicHits(second.bytes, PLAIN_OPTION)).toBe(0);
  });

  it('resets a hand-written group whose state names are the answers', async () => {
    const source = await threePages(plantNamedStateRadio);
    expect(forensicHits(await keepPagesUncut(source, [1]), NAMED_STATE)).toBeGreaterThan(0);

    const { bytes, cut } = await keepPages(source, [1]);
    expect(cut).toEqual({ annotationsCut: 1, fieldsDropped: 0 });
    expect(forensicHits(bytes, NAMED_STATE)).toBe(0);
    const document = await reopen(bytes);
    expect(textAt(document, fieldOfFirstBox(document, 1), 'V')).toBe('Off');
  });
});

describe('a form carried over with the pages', () => {
  it('takes a dropped field out of the calculation order and the field list', async () => {
    const source = await threePages(plantCalculation);
    const leaked = await keepPagesUncut(source, [1], ['AcroForm']);
    expect(forensicHits(leaked, CALC_VALUE)).toBeGreaterThan(0);

    const { bytes, cut } = await keepPages(source, [1], ['AcroForm']);
    expect(cut).toEqual({ annotationsCut: 1, fieldsDropped: 1 });
    expect(forensicHits(bytes, CALC_VALUE)).toBe(0);
    const document = await reopen(bytes);
    const form = dictAt(document, document.catalog, 'AcroForm');
    expect(sizeAt(document, form, 'Fields')).toBe(1);
    expect(sizeAt(document, form, 'CO')).toBe(1);
    expect(textAt(document, fieldOfFirstBox(document, 1), 'T')).toBe('subtotal');
  });

  it('drops a field merged with its only box, and leaves a field that never had one', async () => {
    const source = await threePages(plantMergedFields);
    const leaked = await keepPagesUncut(source, [1], ['AcroForm']);
    expect(forensicHits(leaked, MERGED_VALUE)).toBeGreaterThan(0);

    const { bytes, cut } = await keepPages(source, [1], ['AcroForm']);
    expect(cut).toEqual({ annotationsCut: 1, fieldsDropped: 1 });
    expect(forensicHits(bytes, MERGED_VALUE)).toBe(0);
    expect(forensicHits(bytes, BARE_VALUE)).toBeGreaterThan(0);
    const document = await reopen(bytes);
    const form = dictAt(document, document.catalog, 'AcroForm');
    expect(sizeAt(document, form, 'Fields')).toBe(2);
    expect(annotsOf(document, 1)).toHaveLength(1);
  });
});
