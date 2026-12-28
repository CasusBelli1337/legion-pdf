/**
 * The words of the redaction report an attorney keeps for the file — every
 * line taken from the verified receipt, never a stock sentence of success.
 *
 * By default the report names no redacted term: a list of the names that were
 * redacted is itself a sensitive document. Terms become "Term 1", "Term 2", and
 * any term inside a file name is masked too, because a file name is the first
 * thing that travels.
 */

import { maskTermTokens } from '@shared/mask-terms';
import type { RedactVerifyResult, RemovedAnnotation } from '@shared/types';

export interface ReportInput {
  sourceFileName: string;
  /** Where the redacted file is saved, or its tab name when not saved yet. */
  redactedFile: string;
  redactedSaved: boolean;
  receipt: RedactVerifyResult;
  includeTerms: boolean;
  createdAt: Date;
}

export interface ReportSection {
  heading: string;
  lines: string[];
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The term as the report may print it. */
export function termLabel(input: ReportInput, index: number): string {
  const term = input.receipt.terms[index]?.text ?? '';
  return input.includeTerms ? `"${term}"` : `Term ${index + 1}`;
}

/** Text with every word of every redacted term masked, unless the report may name them. */
export function maskTerms(
  text: string,
  input: Pick<ReportInput, 'receipt' | 'includeTerms'>
): string {
  if (input.includeTerms) return text;
  return maskTermTokens(
    text,
    input.receipt.terms.map((term) => term.text)
  );
}

const NO_FILE_NAMES =
  'File names are left out of this report: a file name can carry a redacted name.';

/** Which files: named only in the version that may name terms; never a folder otherwise. */
function fileLines(input: ReportInput): string[] {
  if (!input.includeTerms) {
    return [
      'The original file was not changed.',
      `${input.redactedSaved ? 'The redacted copy is saved.' : 'The redacted copy is not saved yet.'} ${NO_FILE_NAMES}`,
    ];
  }
  return [
    `Original file: ${input.sourceFileName} (not changed).`,
    `${input.redactedSaved ? 'Redacted file' : 'Redacted copy, not saved yet'}: ${input.redactedFile}.`,
  ];
}

function termLines(input: ReportInput): string[] {
  return input.receipt.terms.map((term, index) =>
    term.remaining === 0
      ? `${termLabel(input, index)}: 0 copies left that can be read or copied.`
      : `${termLabel(input, index)}: ${plural(term.remaining, 'copy', 'copies')} left on pages that were not marked.`
  );
}

function removedLines(removed: readonly RemovedAnnotation[]): string[] {
  const lines: string[] = [];
  const quoting = removed.filter((item) => item.reason === 'quotes-term');
  const onRedacted = removed.filter((item) => item.reason === 'on-redacted-page');
  const unsearched = removed.filter((item) => item.reason === 'could-not-search');
  const pages = (items: readonly RemovedAnnotation[]): string => {
    const list = [...new Set(items.map((item) => item.page))].sort((a, b) => a - b);
    return `${list.length === 1 ? 'page' : 'pages'} ${list.join(', ')}`;
  };
  if (quoting.length > 0) {
    lines.push(
      `${plural(quoting.length, 'comment or link')} quoting a redacted term removed (${pages(quoting)}).`
    );
  }
  if (onRedacted.length > 0) {
    lines.push(
      `${plural(onRedacted.length, 'sticky note')} on the redacted pages removed with the page (${pages(onRedacted)}).`
    );
  }
  if (unsearched.length > 0) {
    lines.push(
      `${plural(unsearched.length, 'attached file')} that could not be searched removed (${pages(unsearched)}).`
    );
  }
  return lines.length > 0 ? lines : ['No comments needed to be removed.'];
}

function hiddenLines(input: ReportInput): string[] {
  const carry = input.receipt.carryOver;
  if (carry === undefined) return [];
  const lines: string[] = [];
  if (carry.infoKept.length > 0)
    lines.push(`Document properties kept: ${carry.infoKept.join(', ')}.`);
  if (carry.infoDropped.length > 0) {
    lines.push(
      `Document properties dropped because they quoted a redacted term: ${carry.infoDropped.join(', ')}.`
    );
  }
  for (const item of carry.notCarried) lines.push(`Not carried into the redacted file: ${item}.`);
  return lines;
}

function stillReadable(input: ReportInput): string[] {
  const carriers = input.receipt.carriers ?? [];
  if (carriers.length === 0) return ['Nowhere outside the page text.'];
  return carriers.map((hit) => {
    if (hit.unsearchable === true) {
      return `The ${maskTerms(hit.where, input)} could not be searched and was kept at your choice.`;
    }
    const index = input.receipt.terms.findIndex((term) => term.text === hit.term);
    return `${termLabel(input, Math.max(0, index))} is still readable in the ${hit.where}.`;
  });
}

/** Every section of the report, in reading order. */
export function reportSections(input: ReportInput): ReportSection[] {
  const { receipt } = input;
  const pages = receipt.pagesRebuilt;
  return [
    {
      heading: 'What was redacted',
      lines: [
        ...fileLines(input),
        `${plural(receipt.instancesDestroyed, 'mark')} on ${plural(pages.length, 'page')} (${pages.join(', ')}) destroyed; ${pages.length === 1 ? 'that page was' : 'those pages were'} rebuilt from a picture with the marks burned in.`,
      ],
    },
    { heading: 'Each term', lines: termLines(input) },
    {
      heading: 'Comments',
      lines: removedLines(receipt.carryOver?.annotationsRemoved ?? []),
    },
    { heading: 'Still readable outside the page text', lines: stillReadable(input) },
    { heading: 'Hidden information', lines: hiddenLines(input) },
    {
      heading: 'How this was checked',
      lines: [
        'The saved file was re-opened from its bytes. Every part of the file was decoded and searched in every text encoding. Each rebuilt page was read back for any text at all. Every comment, form field, bookmark, property, attachment and tag was searched.',
        input.includeTerms
          ? 'This report names the redacted terms. Keep it as confidential as the original.'
          : 'This report gives counts and page numbers only. It does not name the redacted terms.',
      ],
    },
  ].filter((section) => section.lines.length > 0);
}
