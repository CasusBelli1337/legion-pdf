import { countOf } from '@shared/plural';

/** The scan notice's words: which pages have no text, what that means here, and the fix. */
export function scanNoticeText(
  missing: number,
  total: number,
  effect: string,
  ocr: string
): string {
  const where =
    missing === total
      ? 'There is no text behind its pages'
      : `${countOf(missing, 'page')} of ${total} ${missing === 1 ? 'has' : 'have'} no text behind ${missing === 1 ? 'it' : 'them'}`;
  return `${where}, so ${effect}. ${ocr} reads the words first, on this computer.`;
}
