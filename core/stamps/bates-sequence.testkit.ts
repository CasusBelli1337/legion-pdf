/**
 * TEST SUPPORT ONLY — never imported by shipping code.
 *
 * Checks a Bates run the way opposing counsel would: read the text of every page
 * back with pdfjs (the engine the viewer uses, not the code that drew it) and
 * confirm each numbered page carries exactly ONE production number, in order,
 * with no gap and no repeat — and that pages outside the run carry none.
 */

import { extractAllText } from '../ocr/pdfjs-extract.testkit';

export interface BatesSequenceSpec {
  prefix: string;
  suffix?: string;
  padWidth: number;
  /** The number the first numbered page should carry. */
  first: number;
  /** 1-based pages that should be numbered, in order. Omit for every page. */
  pages?: readonly number[];
}

export interface BatesSequenceReport {
  /** The numbers read back, one entry per page; null where a page had none. */
  found: (number | null)[];
  /** Plain descriptions of every gap, repeat, or stray number. Empty means proven. */
  problems: string[];
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function numbersOn(text: string, spec: BatesSequenceSpec): string[] {
  const pattern = new RegExp(
    `${escape(spec.prefix)}(\\d{${spec.padWidth},})${escape(spec.suffix ?? '')}`,
    'g'
  );
  return [...text.matchAll(pattern)].map((match) => match[1] ?? '');
}

function checkPage(page: number, numbers: string[], expected: number | null): string | null {
  if (expected === null) {
    return numbers.length === 0 ? null : `page ${page} should carry no number, has ${numbers[0]}`;
  }
  if (numbers.length === 0) return `page ${page} has no Bates number`;
  if (numbers.length > 1) return `page ${page} carries ${numbers.length} Bates numbers`;
  const value = Number(numbers[0]);
  return value === expected ? null : `page ${page} carries ${value}, expected ${expected}`;
}

export async function checkBatesSequence(
  bytes: Uint8Array,
  pageCount: number,
  spec: BatesSequenceSpec
): Promise<BatesSequenceReport> {
  const texts = await extractAllText(bytes, pageCount);
  const numbered = spec.pages ?? texts.map((_text, index) => index + 1);
  const order = new Map(numbered.map((page, index) => [page, spec.first + index]));
  const found: (number | null)[] = [];
  const problems: string[] = [];
  const seen = new Set<number>();

  texts.forEach((text, index) => {
    const page = index + 1;
    const numbers = numbersOn(text, spec);
    const value = numbers.length === 1 ? Number(numbers[0]) : null;
    found.push(value);
    const problem = checkPage(page, numbers, order.get(page) ?? null);
    if (problem !== null) problems.push(problem);
    if (value !== null && seen.has(value)) problems.push(`${value} appears on more than one page`);
    if (value !== null) seen.add(value);
  });
  return { found, problems };
}
