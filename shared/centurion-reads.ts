/**
 * What of the open document goes to the chosen AI provider when the attorney asks Centurion
 * a question – stated once. The request builder (`src/lib/extract-text.ts`)
 * asks `sentAs` how each kind of text travels, and the panel's line
 * (`centurionReadsLine`) is written from the same table, so the panel cannot
 * promise one thing while the request does another.
 * `src/features/centurion/centurion-reads.test.ts` builds a real request from a
 * PDF with something planted for every row and holds each row to it.
 */

export type ReadRule =
  /** Goes as it is. */
  | 'sent'
  /** Goes, wrapped in a label that says nobody can see it on the page. */
  | 'labelled'
  /** Does not go; a note stands in its place. */
  | 'left-out'
  /** No part of the request is built from it. */
  | 'never';

export const CENTURION_READS = {
  pageText: { rule: 'sent', words: 'the text of the pages you chose' },
  hiddenText: { rule: 'labelled', words: 'text nobody can see on the page' },
  pendingMarks: { rule: 'left-out', words: 'text under redaction marks you have not applied' },
  comments: { rule: 'never', words: 'comments' },
  formAnswers: { rule: 'never', words: 'form answers' },
  bookmarks: { rule: 'never', words: 'bookmarks' },
  properties: { rule: 'never', words: 'document properties' },
} as const satisfies Record<string, { rule: ReadRule; words: string }>;

export type ReadKind = keyof typeof CENTURION_READS;

export const HIDDEN_OPEN = '[hidden text: ';
export const WITHHELD = '[marked for redaction – not sent]';

/** One piece of the document's text as the request carries it. */
export function sentAs(kind: ReadKind, text: string): string {
  const rule: ReadRule = CENTURION_READS[kind].rule;
  if (rule === 'sent') return text;
  if (rule === 'labelled') return `${HIDDEN_OPEN}${text}]`;
  return rule === 'left-out' ? WITHHELD : '';
}

function listOf(rule: ReadRule): string {
  const words = Object.values(CENTURION_READS)
    .filter((entry) => entry.rule === rule)
    .map((entry) => entry.words);
  if (words.length < 2) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

function sentence(rule: ReadRule, write: (list: string) => string): string[] {
  const list = listOf(rule);
  return list === '' ? [] : [write(list)];
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The panel's line: what Centurion can read, in plain English, from the table. */
export function centurionReadsLine(provider: string): string {
  return [
    ...sentence('sent', (list) => `What goes to ${provider} when you ask: ${list}.`),
    ...sentence('labelled', (list) => `${capital(list)} goes too, marked as hidden.`),
    ...sentence('left-out', (list) => `${capital(list)} is left out.`),
    ...sentence('never', (list) => `Never sent: ${list}.`),
  ].join(' ');
}
