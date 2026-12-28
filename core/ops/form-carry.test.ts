/**
 * A court form through every page operation: the form stays a form. Kept
 * pages keep their fields, values and form-wide settings, removed pages take
 * theirs with them, and the result can still be filled by the app (pdf.js's
 * field list, fill-form.ts) – not merely hold the objects.
 */

import { describe, expect, it } from 'vitest';
import {
  FIELDS,
  FORM_DA,
  PAGE_ONE_FIELDS,
  PAGE_THREE_FIELDS,
  PAGE_TWO_FIELDS,
  ROOT,
  VALUES,
  courtFormPdf,
  plainPdf,
} from './court-form.testkit';
import { deletePages } from './delete-pages';
import { extractPages } from './extract';
import { fillFormFields } from './fill-form';
import { formFacts, pdfjsFields, type FormFacts } from './form-facts.testkit';
import { insertBlankPages, insertPagesFrom } from './insert';
import { mergeDocuments } from './merge';
import { reorderPages } from './reorder';
import { rotatePages } from './rotate';
import { splitByRanges } from './split';

const ALL_FIELDS = [
  ...PAGE_ONE_FIELDS,
  ...PAGE_TWO_FIELDS,
  ...PAGE_THREE_FIELDS,
  FIELDS.shortTitle,
];

function expectFormSettings(facts: FormFacts): void {
  expect(facts.hasForm).toBe(true);
  expect(facts.da).toBe(FORM_DA);
  expect(facts.drFonts).toContain('Helv');
  expect(facts.needAppearances).toBe(true);
}

/** The field names pdf-lib and pdf.js both see, and where pdf.js puts each box. */
async function expectFields(
  bytes: Uint8Array,
  names: readonly string[],
  pages: Record<string, number[]>
): Promise<FormFacts> {
  const facts = await formFacts(bytes);
  expect([...facts.fields.keys()].sort()).toEqual([...names].sort());
  const viewer = await pdfjsFields(bytes);
  expect([...viewer.keys()].sort()).toEqual([...names].sort());
  for (const [name, expected] of Object.entries(pages)) {
    expect(facts.fields.get(name)?.pages, name).toEqual(expected);
    expect(viewer.get(name)?.pages, name).toEqual(expected);
  }
  return facts;
}

function expectKeptValues(facts: FormFacts, names: readonly string[]): void {
  const expected: Record<string, string | boolean> = {
    [FIELDS.partyName]: VALUES.partyName,
    [FIELDS.caseNumber]: VALUES.caseNumber,
    [FIELDS.married]: true,
    [FIELDS.shortTitle]: VALUES.shortTitle,
    [FIELDS.income]: VALUES.income,
    [FIELDS.subtotal]: VALUES.subtotal,
    [FIELDS.frequency]: VALUES.frequency,
    [FIELDS.county]: VALUES.county,
    [FIELDS.total]: VALUES.total,
    [FIELDS.signer]: VALUES.signer,
  };
  for (const name of names) expect(facts.fields.get(name)?.value, name).toBe(expected[name]);
}

/** Fills one field through the app's own fill path and reads it back. */
async function expectFillable(bytes: Uint8Array, name: string): Promise<void> {
  const value = 'Avery Q. Lindqvist';
  const filled = await fillFormFields(bytes, { values: [{ name, value }] });
  expect((await formFacts(filled.bytes)).fields.get(name)?.value).toBe(value);
  expect((await pdfjsFields(filled.bytes)).get(name)?.value).toBe(value);
}

describe('the fixture', () => {
  it('is a filled three-page form both readers see', async () => {
    const bytes = await courtFormPdf();
    const facts = await expectFields(bytes, ALL_FIELDS, {
      [FIELDS.shortTitle]: [1, 3],
      [FIELDS.frequency]: [2, 2],
    });
    expectFormSettings(facts);
    expectKeptValues(facts, ALL_FIELDS);
    expect(facts.calculationOrder).toEqual([FIELDS.subtotal, FIELDS.total]);
  });
});

describe('pages removed: Delete, Extract, Split', () => {
  const KEPT = [...PAGE_ONE_FIELDS, ...PAGE_THREE_FIELDS, FIELDS.shortTitle];

  it('Delete keeps the form for the kept pages and takes the deleted page’s fields', async () => {
    const { bytes } = await deletePages(await courtFormPdf(), { pages: [2] });
    const facts = await expectFields(bytes, KEPT, {
      [FIELDS.partyName]: [1],
      [FIELDS.total]: [2],
      [FIELDS.shortTitle]: [1, 2],
    });
    expectFormSettings(facts);
    expectKeptValues(facts, KEPT);
    expect(facts.calculationOrder).toEqual([FIELDS.total]);
    await expectFillable(bytes, FIELDS.signer);
  });

  it('Extract gives both halves a working form', async () => {
    const result = await extractPages(await courtFormPdf(), {
      pages: [2],
      removeFromSource: true,
    });
    const extracted = await expectFields(result.bytes, PAGE_TWO_FIELDS, {
      [FIELDS.frequency]: [1, 1],
    });
    expectFormSettings(extracted);
    expectKeptValues(extracted, PAGE_TWO_FIELDS);
    expect(extracted.calculationOrder).toEqual([FIELDS.subtotal]);
    await expectFillable(result.bytes, FIELDS.income);

    const remainder = await expectFields(result.detail.sourceBytes, KEPT, {
      [FIELDS.shortTitle]: [1, 2],
    });
    expect(remainder.calculationOrder).toEqual([FIELDS.total]);
    await expectFillable(result.detail.sourceBytes, FIELDS.partyName);
  });

  it('Split gives each part the fields of its own pages', async () => {
    const { detail } = await splitByRanges(await courtFormPdf(), ['1', '2-3']);
    const [first, second] = detail.parts as [Uint8Array, Uint8Array];
    await expectFields(first, [...PAGE_ONE_FIELDS, FIELDS.shortTitle], {
      [FIELDS.shortTitle]: [1],
    });
    const later = await expectFields(
      second,
      [...PAGE_TWO_FIELDS, ...PAGE_THREE_FIELDS, FIELDS.shortTitle],
      { [FIELDS.total]: [2], [FIELDS.shortTitle]: [2] }
    );
    expectFormSettings(later);
    expect(later.calculationOrder).toEqual([FIELDS.subtotal, FIELDS.total]);
    await expectFillable(first, FIELDS.caseNumber);
    await expectFillable(second, FIELDS.signer);
  });

  it('a document left with none of the form’s boxes carries no empty form', async () => {
    const padded = await insertBlankPages(await courtFormPdf(), { atPage: 1, count: 1 });
    const { bytes } = await extractPages(padded.bytes, { pages: [1], removeFromSource: false });
    const facts = await formFacts(bytes);
    expect(facts.hasForm).toBe(false);
    expect(await pdfjsFields(bytes)).toEqual(new Map());
  });
});

describe('pages moved or turned in place: Reorder, Rotate, Insert blank', () => {
  it('Reorder moves every box with its page', async () => {
    const { bytes } = await reorderPages(await courtFormPdf(), { order: [3, 1, 2] });
    const facts = await expectFields(bytes, ALL_FIELDS, {
      [FIELDS.partyName]: [2],
      [FIELDS.income]: [3],
      [FIELDS.total]: [1],
      [FIELDS.shortTitle]: [2, 1],
    });
    expectFormSettings(facts);
    expectKeptValues(facts, ALL_FIELDS);
    await expectFillable(bytes, FIELDS.total);
  });

  it('Rotate and Insert blank leave the form whole', async () => {
    const rotated = await rotatePages(await courtFormPdf(), { pages: [2], degrees: 90 });
    expectKeptValues(await expectFields(rotated.bytes, ALL_FIELDS, {}), ALL_FIELDS);
    await expectFillable(rotated.bytes, FIELDS.income);
    const blank = await insertBlankPages(rotated.bytes, { atPage: 1, count: 1 });
    const facts = await expectFields(blank.bytes, ALL_FIELDS, { [FIELDS.shortTitle]: [2, 4] });
    expect(facts.calculationOrder).toEqual([FIELDS.subtotal, FIELDS.total]);
  });
});

describe('two forms in one file: Insert and Combine', () => {
  it('Insert brings the inserted form into a document that had none', async () => {
    const result = await insertPagesFrom(await plainPdf(2), {
      atPage: 2,
      sourceBytes: await courtFormPdf(),
    });
    const facts = await expectFields(result.bytes, ALL_FIELDS, { [FIELDS.shortTitle]: [2, 4] });
    expectFormSettings(facts);
    expect(facts.calculationOrder).toEqual([FIELDS.subtotal, FIELDS.total]);
    expect(result.detail.fieldsRenamed).toBe(0);
    await expectFillable(result.bytes, FIELDS.partyName);
  });

  it('Insert renames the inserted copy of the same form so the two do not share answers', async () => {
    const form = await courtFormPdf();
    const result = await insertPagesFrom(form, { atPage: 4, sourceBytes: form, sourcePages: [1] });
    const renamed = PAGE_ONE_FIELDS.map((name) => name.replace(ROOT, `${ROOT}_2`));
    const facts = await expectFields(
      result.bytes,
      [...ALL_FIELDS, ...renamed, `${ROOT}_2.ShortTitle[0]`],
      { [FIELDS.partyName]: [1], [`${ROOT}_2.ShortTitle[0]`]: [4] }
    );
    expect(result.detail.fieldsRenamed).toBe(4);
    expect(facts.calculationOrder).toEqual([FIELDS.subtotal, FIELDS.total]);
    await expectFillable(result.bytes, renamed[0] ?? '');
    const after = await fillFormFields(result.bytes, {
      values: [{ name: renamed[0] ?? '', value: 'Avery Q. Lindqvist' }],
    });
    expect((await formFacts(after.bytes)).fields.get(FIELDS.partyName)?.value).toBe(
      VALUES.partyName
    );
  });
});

describe('a hybrid form’s XFA copy', () => {
  it('is not carried once the field set changes, so no reader prefers a stale copy', async () => {
    const hybrid = await courtFormPdf(true);
    expect((await formFacts(hybrid)).hasXfa).toBe(true);
    const deleted = await deletePages(hybrid, { pages: [2] });
    expect((await formFacts(deleted.bytes)).hasXfa).toBe(false);
    const inserted = await insertPagesFrom(await courtFormPdf(true), {
      atPage: 1,
      sourceBytes: await courtFormPdf(),
      sourcePages: [3],
    });
    const facts = await formFacts(inserted.bytes);
    expect(facts.hasXfa).toBe(false);
    expect(facts.fields.has(`${ROOT}_2.Page3[0].Total[0]`)).toBe(true);
  });
});

describe('Combine', () => {
  it('renames the second copy of a form, file by file, and says how many', async () => {
    const form = await courtFormPdf();
    const result = await mergeDocuments(
      [
        { name: 'Whitfield FL.pdf', bytes: form },
        { name: 'Cover.pdf', bytes: await plainPdf(1) },
        { name: 'Whitfield FL copy.pdf', bytes: form },
      ],
      { preserveBookmarks: true }
    );
    const second = ALL_FIELDS.map((name) => name.replace(ROOT, `${ROOT}_3`));
    const facts = await expectFields(result.bytes, [...ALL_FIELDS, ...second], {
      [FIELDS.shortTitle]: [1, 3],
      [`${ROOT}_3.ShortTitle[0]`]: [5, 7],
      [`${ROOT}_3.Page2[0].Frequency[0]`]: [6, 6],
    });
    expectFormSettings(facts);
    expectKeptValues(facts, ALL_FIELDS);
    expect(facts.calculationOrder).toEqual([
      FIELDS.subtotal,
      FIELDS.total,
      `${ROOT}_3.Page2[0].Subtotal[0]`,
      `${ROOT}_3.Page3[0].Total[0]`,
    ]);
    expect(result.detail.fieldsRenamed).toBe(ALL_FIELDS.length);
    await expectFillable(result.bytes, `${ROOT}_3.Page1[0].Caption[0].PartyName[0]`);
  });

  it('renames nothing when the forms do not clash', async () => {
    const result = await mergeDocuments(
      [
        { name: 'Cover.pdf', bytes: await plainPdf(1) },
        { name: 'Whitfield FL.pdf', bytes: await courtFormPdf() },
      ],
      { preserveBookmarks: false }
    );
    await expectFields(result.bytes, ALL_FIELDS, { [FIELDS.shortTitle]: [2, 4] });
    expect(result.detail.fieldsRenamed).toBe(0);
  });
});
