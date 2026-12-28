/**
 * What the pages are made of, in words that are true for each kind of PDF.
 * A page with no text behind it is not always a scan: a fillable court form
 * keeps its words in the form's fields, and calling its pages "pictures" (as
 * this panel once did) sends the attorney to OCR for nothing. So a page with
 * no text is only called scanned when a picture is really drawn on it.
 */

import { countOf } from '@shared/plural';

export interface TextPages {
  withText: number;
  total: number;
}

/** Whether the first page draws a picture – asked only when no page has text. */
export type FirstPageLook = 'picture' | 'no-picture' | 'unknown';

export interface TextFactInputs {
  /** Pages that carry real text, or where that check stands. */
  textPages: TextPages | 'checking' | 'unknown';
  /** Form fields in the file; null while they are being read. */
  formFields: number | 'unknown' | null;
  /** Null while it is being looked at (or not needed yet). */
  firstPage: FirstPageLook | null;
}

export interface FactValue {
  value: string;
  quiet?: boolean;
}

const CHECKING: FactValue = { value: 'Checking', quiet: true };
const COULD_NOT: FactValue = { value: 'Could not check', quiet: true };

function hasFields(formFields: TextFactInputs['formFields']): boolean {
  return typeof formFields === 'number' && formFields > 0;
}

/** Not one page has text: say why, as far as the file shows it. */
function describeNoText({ formFields, firstPage }: TextFactInputs): FactValue {
  if (firstPage === null) return CHECKING;
  if (firstPage === 'picture') {
    return {
      value: 'Scanned pages – no searchable text. Recognize text (OCR) makes them searchable.',
    };
  }
  if (hasFields(formFields))
    return { value: "None on the pages – the words are in the form's fields" };
  return { value: 'No – the pages have no text to search' };
}

export function describeText(inputs: TextFactInputs): FactValue {
  const { textPages } = inputs;
  if (textPages === 'checking') return CHECKING;
  if (textPages === 'unknown') return COULD_NOT;
  const { withText, total } = textPages;
  if (total > 0 && withText >= total) return { value: 'Yes – every page has text you can search' };
  if (withText === 0) return describeNoText(inputs);
  const of = `${withText.toLocaleString('en-US')} of ${countOf(total, 'page')}`;
  return { value: `On ${of}. Recognize text (OCR) can do the rest.` };
}

export function describeForm(formFields: TextFactInputs['formFields']): FactValue {
  if (formFields === null) return CHECKING;
  if (formFields === 'unknown') return COULD_NOT;
  if (formFields === 0) return { value: 'No' };
  return { value: `Yes – ${countOf(formFields, 'field')} to fill in` };
}
