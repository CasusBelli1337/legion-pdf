/**
 * What a combine says when it lands. When it does not, the reason comes from
 * the app-wide plain-error table (`describeError`), which names a file that has
 * gone missing, is open in Word, or is not really a PDF.
 */

import { countOf, digits } from '@shared/plural';

/**
 * Said whenever two forms landed in one file and a later one's fields were
 * renamed (core/ops/form-carry.ts): otherwise the attorney finds "_2" on a
 * field name and wonders where it came from. Null when nothing was renamed.
 */
export function renamedFieldsSentence(count: number): string | null {
  if (count === 0) return null;
  const verb = count === 1 ? 'was' : 'were';
  return `${countOf(count, 'form field')} ${verb} renamed so the forms do not share answers.`;
}

/**
 * The receipt after a combine, saying whether each file got its bookmark, then
 * what converting a non-PDF had to say (`MergeDetail.notes`, each led by its
 * file's name), so a web page that came in without its pictures is not news
 * the attorney only finds on page 40.
 */
export function combinedReceipt(
  files: number,
  pages: number,
  bookmarked: boolean,
  fieldsRenamed = 0,
  notes: readonly string[] = []
): string {
  const made = `Combined ${countOf(files, 'file')} into one ${digits(pages)}-page document`;
  const receipt = bookmarked ? `${made}, with a bookmark at the start of each file.` : `${made}.`;
  return [receipt, renamedFieldsSentence(fieldsRenamed), ...notes].filter(Boolean).join(' ');
}
