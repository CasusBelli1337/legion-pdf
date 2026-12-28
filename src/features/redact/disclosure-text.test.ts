import { describe, expect, it } from 'vitest';
import type { TextCarrierHit } from '@shared/types';
import { disclosureLines, hasRemovableCarriers, listPages } from './disclosure-text';

const NAME = 'Daniel R. Ashford';

function hit(kind: TextCarrierHit['kind'], page?: number, term = NAME): TextCarrierHit {
  return page === undefined
    ? { kind, term, where: kind }
    : { kind, term, page, where: `${kind} on page ${page}` };
}

describe('where else a term lives, said before anything is destroyed', () => {
  it('groups comments with their pages, the way the brief words it', () => {
    expect(disclosureLines([hit('comment', 9), hit('comment', 2)])).toEqual([
      `2 comments (pages 2 and 9) quote "${NAME}"`,
    ]);
  });

  it('uses the singular for one place, and lists places with no page plainly', () => {
    expect(disclosureLines([hit('document-info'), hit('bookmark')])).toEqual([
      `1 bookmark quotes "${NAME}"`,
      `1 document property quotes "${NAME}"`,
    ]);
  });

  it('counts things, not terms: one comment quoting three terms is one comment', () => {
    const quoting = (term: string): TextCarrierHit => ({
      ...hit('comment', 1, term),
      items: ['8 0 R'],
    });
    expect(disclosureLines([quoting(NAME), quoting('545-45-6789'), quoting('Fresno')])).toEqual([
      `1 comment (page 1) quotes "${NAME}", "545-45-6789", "Fresno"`,
    ]);
  });

  it('counts two comments on one page as two, on one page', () => {
    expect(disclosureLines([{ ...hit('comment', 1), items: ['8 0 R', '9 0 R'] }])).toEqual([
      `2 comments (page 1) quote "${NAME}"`,
    ]);
  });

  it("does not count a form's XFA copy as one more field", () => {
    const field = { ...hit('form-field', 2), items: ['5 0 R'] };
    const copy: TextCarrierHit = { kind: 'form-field', term: NAME, where: 'form data (XFA)' };
    expect(disclosureLines([field, copy])).toEqual([`1 form field (page 2) quotes "${NAME}"`]);
  });

  it('gives no number for what the file keeps as one block', () => {
    expect(disclosureLines([hit('tags')])).toEqual([`Accessibility tags quote "${NAME}"`]);
  });

  it('names every term a group quotes, once each', () => {
    const lines = disclosureLines([hit('comment', 2), hit('comment', 4, '545-45-6789')]);
    expect(lines).toEqual([`2 comments (pages 2 and 4) quote "${NAME}", "545-45-6789"`]);
  });

  it('says nothing when the term lives nowhere else', () => {
    expect(disclosureLines([])).toEqual([]);
  });

  it('offers the removal choice only for comments, links and attachments', () => {
    expect(hasRemovableCarriers([hit('bookmark'), hit('form-field', 4)])).toBe(false);
    expect(hasRemovableCarriers([hit('link', 3)])).toBe(true);
  });

  it('lists pages in order without repeats', () => {
    expect(listPages([9, 2, 9, 5])).toBe('2, 5 and 9');
    expect(listPages([4])).toBe('4');
  });
});

describe('attached files that could not be searched', () => {
  it('says so and that they are removed by default', () => {
    expect(
      disclosureLines([
        {
          kind: 'attachment',
          term: '',
          where: 'attached file "notes.docx" on page 3',
          page: 3,
          unsearchable: true,
        },
      ])
    ).toEqual([
      '1 attached file could not be searched ("notes.docx" on page 3) – it is removed unless you uncheck the box below',
    ]);
  });
});
