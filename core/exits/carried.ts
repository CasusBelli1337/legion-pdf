/**
 * What a PDF still carries, read quickly from its structure: no page is drawn.
 * Asked just before the file leaves the computer, on the very bytes that go.
 *
 * The hidden-information counts come from the same survey the "Remove hidden
 * information" checklist uses (`inspectHiddenInformation`, without the render
 * look), so the two never disagree about what is in a file. Added here: the
 * author and title in the document properties, form answers, and digital
 * signatures – things that tool always removes, or never does.
 *
 * A part that cannot be read is said (`unchecked`), never taken as clean.
 */

import {
  PDFCheckBox,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFSignature,
  PDFTextField,
} from 'pdf-lib';
import type { PDFDocument, PDFField } from 'pdf-lib';
import { CARRIED_KINDS } from '@shared/carried';
import type { CarriedItem, CarriedKind } from '@shared/carried';
import type { HiddenCategory } from '@shared/types';
import { throwIfTooLarge } from '../streams/decode-capped';
import { detectSignatures } from '../esign';
import { inspectHiddenInformation, loadPdf } from '../ops';

/** The checklist categories that are worth a line before a file goes out. */
const FROM_CHECKLIST: Partial<Record<HiddenCategory, CarriedKind>> = {
  comments: 'comments',
  attachments: 'attachments',
  'hidden-layers': 'hidden-layers',
  'print-layers': 'print-layers',
  'hidden-text': 'hidden-text',
  'outside-page': 'outside-page',
  'hidden-fields': 'hidden-fields',
  scripts: 'scripts',
  bookmarks: 'bookmarks',
};

const UNCHECKED: CarriedItem = { kind: 'unchecked', count: 1, pages: [] };

function hasAnswer(field: PDFField): boolean {
  if (field instanceof PDFSignature) return false;
  if (field instanceof PDFTextField) return (field.getText() ?? '') !== '';
  if (field instanceof PDFCheckBox) return field.isChecked();
  if (field instanceof PDFRadioGroup) return field.getSelected() !== undefined;
  if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
    return field.getSelected().length > 0;
  }
  return false;
}

/** Fields with something filled in. A field that cannot be read counts: it may hold an answer. */
function answeredFields(document: PDFDocument): number {
  // getForm() makes an empty form when the file has none; this parse is thrown away.
  return document
    .getForm()
    .getFields()
    .filter((field) => {
      try {
        return hasAnswer(field);
      } catch {
        return true;
      }
    }).length;
}

function properties(document: PDFDocument): CarriedItem | null {
  const author = document.getAuthor()?.trim() ?? '';
  const title = document.getTitle()?.trim() ?? '';
  if (author === '' && title === '') return null;
  return {
    kind: 'properties',
    count: 1,
    pages: [],
    ...(author === '' ? {} : { author }),
    ...(title === '' ? {} : { title }),
  };
}

/** One part of the survey; a part that throws becomes "could not check", not silence. */
async function part(read: () => Promise<CarriedItem[]> | CarriedItem[]): Promise<CarriedItem[]> {
  try {
    return await read();
  } catch (error) {
    throwIfTooLarge(error);
    return [UNCHECKED];
  }
}

async function fromChecklist(bytes: Uint8Array): Promise<CarriedItem[]> {
  const summary = await inspectHiddenInformation(bytes);
  const items = summary.findings.flatMap((finding): CarriedItem[] => {
    const kind = FROM_CHECKLIST[finding.category];
    return kind === undefined ? [] : [{ kind, count: finding.count, pages: finding.pages }];
  });
  const pages = [...new Set(summary.couldNotCheck.flatMap((entry) => entry.pages))].sort(
    (left, right) => left - right
  );
  return pages.length === 0 ? items : [...items, { kind: 'unchecked-text', count: 1, pages }];
}

async function fromDocument(bytes: Uint8Array): Promise<CarriedItem[]> {
  const document = await loadPdf(bytes);
  const found = properties(document);
  const answered = answeredFields(document);
  return [
    ...(found === null ? [] : [found]),
    ...(answered === 0 ? [] : [{ kind: 'form-values' as const, count: answered, pages: [] }]),
  ];
}

async function signatures(bytes: Uint8Array): Promise<CarriedItem[]> {
  const count = (await detectSignatures(bytes)).length;
  return count === 0 ? [] : [{ kind: 'signature', count, pages: [] }];
}

/** Two parts that could not be read are still one "could not check" line. */
function oneUnchecked(items: CarriedItem[]): CarriedItem[] {
  const unchecked = items.filter((item) => item.kind === 'unchecked');
  if (unchecked.length < 2) return items;
  const pages = [...new Set(unchecked.flatMap((item) => item.pages))].sort((a, b) => a - b);
  return [...items.filter((item) => item.kind !== 'unchecked'), { ...UNCHECKED, pages }];
}

/** Everything the file still carries, in the order the strip lists it. Changes nothing. */
export async function surveyCarried(bytes: Uint8Array): Promise<CarriedItem[]> {
  const items = oneUnchecked([
    ...(await part(() => fromChecklist(bytes))),
    ...(await part(() => fromDocument(bytes))),
    ...(await part(() => signatures(bytes))),
  ]);
  return items.sort(
    (left, right) => CARRIED_KINDS.indexOf(left.kind) - CARRIED_KINDS.indexOf(right.kind)
  );
}
