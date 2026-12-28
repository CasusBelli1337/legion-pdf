/**
 * What a PDF still carries when it is about to leave the computer, and the
 * words for it. Main surveys the bytes (`core/exits/carried.ts`); the strip in
 * the renderer and the native prompt in main both say it with these sentences,
 * so the two can never disagree.
 */

import { pagesPhrase } from './page-phrase';
import { countOf } from './plural';

/** In the order the strip lists them: what is most often regretted first. */
export const CARRIED_KINDS = [
  'comments',
  'attachments',
  'properties',
  'hidden-layers',
  'print-layers',
  'hidden-text',
  'outside-page',
  'hidden-fields',
  'scripts',
  'form-values',
  'bookmarks',
  'signature',
  /** Passages whose visibility is in doubt: a matter for the file, not for paper. */
  'unchecked-text',
  /** A part of the survey that could not be read at all. */
  'unchecked',
] as const;

export type CarriedKind = (typeof CARRIED_KINDS)[number];

export interface CarriedItem {
  kind: CarriedKind;
  count: number;
  /** 1-based pages it sits on; empty for file-level items. */
  pages: number[];
  /** `properties` only: the author and the title, as the file gives them. */
  author?: string;
  title?: string;
}

/** Main's answer to "what does this document still carry?" for one way out. */
export interface LeaveSurvey {
  /** What matters for this way out, in list order. Empty: nothing to say. */
  items: CarriedItem[];
  /** The document has changes that are not in the file on disk. */
  unsaved: boolean;
  /** False when there is nothing to say, or the attorney said not to ask again. */
  ask: boolean;
}

const SHOWN_LENGTH = 80;

/** A value from the file, on one line and short: it can never add lines of its own. */
function shown(value: string): string {
  const oneLine = value.replace(/\s+/g, ' ').trim();
  return oneLine.length > SHOWN_LENGTH ? `${oneLine.slice(0, SHOWN_LENGTH - 1)}…` : oneLine;
}

function on(pages: readonly number[]): string {
  return pages.length === 0 ? '' : ` on ${pagesPhrase(pages)}`;
}

function propertiesLine(item: CarriedItem): string {
  const parts = [
    item.author === undefined ? null : `author “${shown(item.author)}”`,
    item.title === undefined ? null : `title “${shown(item.title)}”`,
  ].filter((part): part is string => part !== null);
  return `Document properties: ${parts.join(', ')}`;
}

const LINES: Record<CarriedKind, (item: CarriedItem) => string> = {
  comments: (item) => `${countOf(item.count, 'comment or markup', 'comments and markups')}`,
  attachments: (item) => countOf(item.count, 'attached file'),
  properties: propertiesLine,
  'hidden-layers': (item) => countOf(item.count, 'hidden layer'),
  'print-layers': (item) =>
    `${countOf(item.count, 'layer')}${on(item.pages)} that ${item.count === 1 ? 'does' : 'do'} not show on screen but will show when printed`,
  'hidden-text': (item) => `Text nobody can see${on(item.pages)}`,
  'outside-page': (item) => `Text or pictures placed outside the visible page${on(item.pages)}`,
  'hidden-fields': (item) => countOf(item.count, 'hidden form field'),
  scripts: (item) =>
    countOf(item.count, 'script or automatic action', 'scripts or automatic actions'),
  'form-values': (item) =>
    `${countOf(item.count, 'form field')} with ${item.count === 1 ? 'an answer' : 'answers'} filled in`,
  bookmarks: (item) => countOf(item.count, 'bookmark'),
  signature: (item) => countOf(item.count, 'digital signature'),
  'unchecked-text': (item) =>
    `Text that may or may not show${on(item.pages)} – run Remove hidden information to see it`,
  unchecked: (item) =>
    item.pages.length === 0
      ? 'Legion PDF could not check this document for hidden information'
      : `Legion PDF could not check ${pagesPhrase(item.pages)} for hidden information`,
};

/** One thing the file carries, as a line of the list: no full stop, it is a list item. */
export function carriedLine(item: CarriedItem): string {
  return LINES[item.kind](item);
}

export function carriedLines(items: readonly CarriedItem[]): string[] {
  return items.map(carriedLine);
}

/**
 * Which bytes go. Verified against a signing service run locally: the upload
 * is the document as it is open (the doc store's bytes), never the file on disk.
 */
export function asItIsOpenSentence(unsaved: boolean): string {
  return unsaved
    ? 'The PDF is uploaded as it is open now, with your unsaved changes – not the file on your disk.'
    : 'The PDF is uploaded as it is open now.';
}

export const CARRIED_TITLE = 'This PDF still carries';
export const REMOVE_HIDDEN_LABEL = 'Remove hidden information…';
export const SEND_AS_IS_LABEL = 'Send as it is';
export const DO_NOT_ASK_LABEL = 'Do not ask again for this document';

const COMMENTS_ON_PAPER =
  'Highlights print where they show on the page. A note’s icon prints only if the PDF ' +
  'carries a picture of it, as notes added in Legion PDF do. The words inside a note are not printed.';

/** What the paper shows that the screen does not: content on a layer set to print only. */
function printOnlySentence(item: CarriedItem): string {
  const one = item.count === 1;
  return (
    `${countOf(item.count, 'layer')}${on(item.pages)} that you do not see on screen ` +
    `${one ? 'is' : 'are'} set to print: what ${one ? 'it holds' : 'they hold'} will be on the paper.`
  );
}

/**
 * Print's whole notice: what the paper will show that the screen does not
 * (print-only layers), and what it will and will not show of the comments.
 */
export function printNotice(items: readonly CarriedItem[]): { message: string; detail: string } {
  const comments = items.find((item) => item.kind === 'comments');
  const layers = items.find((item) => item.kind === 'print-layers');
  const unchecked = items.some((item) => item.kind === 'unchecked');
  const said = [
    ...(layers === undefined ? [] : [printOnlySentence(layers)]),
    ...(comments === undefined
      ? []
      : [
          `This document has ${countOf(comments.count, 'comment or markup', 'comments and markups')}.`,
        ]),
    ...(unchecked ? ['Legion PDF could not check this document for comments.'] : []),
  ];
  return {
    message: said.join(' '),
    detail: comments === undefined && !unchecked ? '' : COMMENTS_ON_PAPER,
  };
}

/** The lines the native Send prompt adds when the file carries something. */
export function carriedPromptDetail(items: readonly CarriedItem[], unsaved: boolean): string {
  if (items.length === 0) return '';
  const lines = carriedLines(items).map((line) => `    ${line}`);
  return `\n\n${asItIsOpenSentence(unsaved)} It still carries:\n${lines.join('\n')}`;
}
