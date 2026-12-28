/**
 * The redaction report, as lines built ONLY from the verified receipt main
 * returned. Nothing here is a fixed success sentence: "0 copies left" is
 * written because that term's remaining count is 0, and a count above 0 is
 * said as plainly. The attorney may keep this for the file.
 */

import { carriesTermToken, maskTermTokens } from '@shared/mask-terms';
import type {
  RedactCarryOver,
  RedactVerifyResult,
  RemovedAnnotation,
  TextCarrierKind,
} from '@shared/types';
import { listPages } from './disclosure-text';

export type ReportTone = 'ok' | 'warn' | 'info';

export interface ReportLine {
  tone: ReportTone;
  text: string;
}

/** Where the redacted copy is now, read live from its tab. */
export interface ReportLocation {
  fileName: string;
  filePath: string | null;
}

function counted(count: number, one: string, many: string): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

function pagesClause(pages: readonly number[]): string {
  if (pages.length === 0) return '';
  return ` (${pages.length === 1 ? 'page' : 'pages'} ${listPages(pages)})`;
}

function marksLine(receipt: RedactVerifyResult): ReportLine {
  const pages = receipt.pagesRebuilt;
  return {
    tone: receipt.verified ? 'ok' : 'warn',
    text:
      `${counted(receipt.instancesDestroyed, 'mark', 'marks')} on ` +
      `${counted(pages.length, 'page', 'pages')}${pagesClause(pages)} destroyed and rebuilt`,
  };
}

function termLines(receipt: RedactVerifyResult): ReportLine[] {
  return receipt.terms.map((term) =>
    term.remaining === 0
      ? { tone: 'ok', text: `"${term.text}": 0 copies left that can be read or copied` }
      : {
          tone: 'warn',
          text:
            `"${term.text}": ${counted(term.remaining, 'copy', 'copies')} left that you did not ` +
            'mark – search for the term again to redact those too',
        }
  );
}

const REMOVED_WORDS: Partial<Record<TextCarrierKind, [string, string]>> = {
  comment: ['comment', 'comments'],
  link: ['link', 'links'],
  attachment: ['attached file', 'attached files'],
  'form-field': ['form field', 'form fields'],
};

function removedLine(removed: readonly RemovedAnnotation[]): ReportLine[] {
  if (removed.length === 0) return [];
  const kinds = [...new Set(removed.map((item) => item.kind))];
  const parts = kinds.map((kind) => {
    const items = removed.filter((item) => item.kind === kind);
    const [one, many] = REMOVED_WORDS[kind] ?? ['other item', 'other items'];
    return `${counted(items.length, one, many)}${pagesClause(items.map((item) => item.page))}`;
  });
  return [
    {
      tone: 'ok',
      text: `Removed ${parts.join(' and ')} that quoted a redacted term, sat on a redacted page or could not be searched`,
    },
  ];
}

function hiddenInfoLines(carryOver: RedactCarryOver): ReportLine[] {
  const lines: ReportLine[] = [];
  if (carryOver.infoKept.length > 0) {
    lines.push({
      // Kept on purpose, so not a warning among the successes: but one of them can hold a name.
      tone: 'info',
      text: `Document properties kept: ${carryOver.infoKept.join(', ')}. They can carry a name. Remove them with Remove hidden information.`,
    });
  }
  if (carryOver.infoDropped.length > 0) {
    lines.push({
      tone: 'ok',
      text: `Dropped because they quoted a redacted term: ${carryOver.infoDropped.join(', ')}`,
    });
  }
  if (carryOver.notCarried.length > 0) {
    lines.push({
      tone: 'ok',
      text: `Not carried into the redacted copy: ${carryOver.notCarried.join(', ')}`,
    });
  }
  return lines;
}

function carrierLines(receipt: RedactVerifyResult): ReportLine[] {
  return (receipt.carriers ?? []).map((hit) => ({
    tone: 'warn',
    text:
      hit.unsearchable === true
        ? `Could not be searched, kept at your choice: ${hit.where}`
        : `Still readable: ${hit.where} ("${hit.term}")`,
  }));
}

/** Where the redacted copy is. "The original is untouched" holds: redaction never edits it. */
export function locationLine(
  location: ReportLocation | null,
  terms: readonly string[] = []
): ReportLine {
  if (location === null) {
    return { tone: 'info', text: 'The redacted copy was closed. The original is untouched.' };
  }
  if (location.filePath === null) {
    const name = maskTermTokens(location.fileName, terms);
    return {
      tone: 'info',
      text: `Open in its own tab as "${name}", not saved yet. The original is untouched.`,
    };
  }
  const where = maskTermTokens(location.filePath, terms);
  const warning = carriesTermToken(location.filePath, terms)
    ? ' Its file name or folder contains a redacted name – rename it before it goes out.'
    : '';
  return {
    tone: warning === '' ? 'ok' : 'warn',
    text: `Saved as ${where}. The original is untouched.${warning}`,
  };
}

export function reportLines(
  receipt: RedactVerifyResult,
  location: ReportLocation | null
): ReportLine[] {
  const carryOver = receipt.carryOver;
  return [
    marksLine(receipt),
    ...termLines(receipt),
    ...(carryOver === undefined ? [] : removedLine(carryOver.annotationsRemoved)),
    ...carrierLines(receipt),
    ...(carryOver === undefined
      ? [{ tone: 'info' as const, text: 'Hidden information was not checked in this run.' }]
      : hiddenInfoLines(carryOver)),
    locationLine(
      location,
      receipt.terms.map((term) => term.text)
    ),
  ];
}

export const REPORT_HEADING = 'Redaction report';
export const SAVE_REPORT_LABEL = 'Save the report';
export const INCLUDE_TERMS_LABEL = 'List the redacted terms in the saved report';
export const REPORT_PRIVACY_NOTE =
  'The saved report lists counts and page numbers only. The terms are shown here on screen, not ' +
  'in the file – a list of redacted names is itself sensitive.';
export const TERMS_INCLUDED_WARNING =
  'The saved report will name every redacted term. Keep it as carefully as the unredacted original.';

export function reportSavedText(filePath: string): string {
  return `Report saved as ${filePath}.`;
}
export const REPORT_NOT_SAVED = 'The report was not saved.';
