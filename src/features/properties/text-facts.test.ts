import { describe, expect, it } from 'vitest';
import { describeForm, describeText, type TextFactInputs } from './text-facts';

const ALL_TEXT: TextFactInputs = {
  textPages: { withText: 12, total: 12 },
  formFields: 0,
  firstPage: null,
};
const NO_TEXT = { ...ALL_TEXT, textPages: { withText: 0, total: 60 } };

describe('the Searchable text line', () => {
  it('says yes when every page has text', () => {
    expect(describeText(ALL_TEXT).value).toBe('Yes – every page has text you can search');
  });

  it('counts the pages that have it, with thousands separators', () => {
    const mixed = { ...ALL_TEXT, textPages: { withText: 1200, total: 1504 } };
    expect(describeText(mixed).value).toBe(
      'On 1,200 of 1,504 pages. Recognize text (OCR) can do the rest.'
    );
  });

  it('calls pages scanned only when a picture is really drawn on them', () => {
    expect(describeText({ ...NO_TEXT, firstPage: 'picture' }).value).toBe(
      'Scanned pages – no searchable text. Recognize text (OCR) makes them searchable.'
    );
    expect(describeText({ ...NO_TEXT, firstPage: null })).toEqual({
      value: 'Checking',
      quiet: true,
    });
  });

  it('never calls a fillable form "pictures" or a scan', () => {
    const form = { ...NO_TEXT, formFields: 3, firstPage: 'no-picture' as const };
    expect(describeText(form).value).toBe("None on the pages – the words are in the form's fields");
    expect(describeText(form).value).not.toMatch(/picture|scan/i);
    expect(describeText({ ...form, formFields: 0 }).value).toBe(
      'No – the pages have no text to search'
    );
  });

  it('is quiet while checking and honest when the check failed', () => {
    expect(describeText({ ...ALL_TEXT, textPages: 'checking' }).quiet).toBe(true);
    expect(describeText({ ...ALL_TEXT, textPages: 'unknown' }).value).toBe('Could not check');
  });
});

describe('the Fillable form line', () => {
  it('counts the fields', () => {
    expect(describeForm(0).value).toBe('No');
    expect(describeForm(1).value).toBe('Yes – 1 field to fill in');
    expect(describeForm(1500).value).toBe('Yes – 1,500 fields to fill in');
    expect(describeForm(null).quiet).toBe(true);
    expect(describeForm('unknown').value).toBe('Could not check');
  });
});
