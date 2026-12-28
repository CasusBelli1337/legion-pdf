/**
 * The words a confirm card is made of. Main sends the one-line summary and the
 * settings it validated; this turns those settings into the plain-English lines
 * the attorney reads before pressing Approve — "Prefix: PLAINTIFF", never
 * `{"prefix":"PLAINTIFF"}`.
 *
 * The same validator main used narrows the input again here, so the detail can
 * never describe a shape that was never accepted.
 */

import type { CenturionToolCall, CenturionToolName } from '@shared/types';
import { validateToolCall } from '@shared/centurion-tools';
import { FIELD_TITLES } from '@renderer/features/esign/field-geometry';

/** What the card is called, in the words the tool panels use. */
export const TOOL_TITLES: Record<CenturionToolName, string> = {
  applyBates: 'Bates numbering',
  applyWatermark: 'Watermark',
  applyExhibitStamp: 'Exhibit stamps',
  applyPageNumbers: 'Page numbers',
  setBookmarks: 'Bookmarks',
  suggestRedactions: 'Suggested redactions',
  addSignatureFields: 'Add e-signature fields',
};

export interface DetailLine {
  label: string;
  value: string;
}

const POSITION_WORDS: Record<string, string> = {
  'top-left': 'Top left',
  'top-center': 'Top center',
  'top-right': 'Top right',
  'bottom-left': 'Bottom left',
  'bottom-center': 'Bottom center',
  'bottom-right': 'Bottom right',
};

/** "1-30, 45" — runs collapsed, the way the stamping panels take a range. */
export function formatPageList(pages: number[] | undefined): string {
  if (pages === undefined) return 'Every page';
  const [head, ...rest] = pages;
  if (head === undefined) return 'No pages';

  const parts: string[] = [];
  let start = head;
  let previous = head;
  const flush = (): void => {
    parts.push(start === previous ? `${start}` : `${start}-${previous}`);
  };
  for (const page of rest) {
    if (page === previous + 1) {
      previous = page;
      continue;
    }
    flush();
    start = page;
    previous = page;
  }
  flush();
  return parts.join(', ');
}

function batesLines(
  input: Extract<CenturionToolCall, { name: 'applyBates' }>['input']
): DetailLine[] {
  const first = `${input.prefix}${String(input.startNumber).padStart(input.padWidth, '0')}`;
  return [
    { label: 'First number', value: first },
    { label: 'Prefix', value: input.prefix === '' ? 'None' : input.prefix },
    { label: 'Position', value: POSITION_WORDS[input.position] ?? input.position },
    { label: 'Pages', value: formatPageList(input.pages) },
  ];
}

const PLACEMENT_WORDS: Record<string, string> = {
  'right-of': 'right of',
  above: 'above',
  below: 'below',
  on: 'on',
};

/** How many field lines a card shows before collapsing into "…and N more". */
const MAX_FIELD_LINES = 8;

/** One line per field: `Signature — Jane Smith, p. 4, right of "By:"`. */
function signatureLines(
  input: Extract<CenturionToolCall, { name: 'addSignatureFields' }>['input']
): DetailLine[] {
  const names = new Map(
    input.signers.map((signer) => [signer.email.trim().toLowerCase(), signer.name])
  );
  const lines = input.fields.slice(0, MAX_FIELD_LINES).map((field) => ({
    label: FIELD_TITLES[field.kind],
    value: `${names.get(field.signerEmail.trim().toLowerCase()) ?? field.signerEmail}, p. ${field.page}, ${PLACEMENT_WORDS[field.placement] ?? field.placement} "${field.anchorText}"`,
  }));
  const more = input.fields.length - MAX_FIELD_LINES;
  if (more > 0) lines.push({ label: '…', value: `and ${more} more field${more === 1 ? '' : 's'}` });
  return lines;
}

const LINES: {
  [K in CenturionToolName]: (call: Extract<CenturionToolCall, { name: K }>) => DetailLine[];
} = {
  applyBates: (call) => batesLines(call.input),

  applyWatermark: (call) => [
    { label: 'Text', value: call.input.text },
    { label: 'Direction', value: call.input.orientation === 'diagonal' ? 'Diagonal' : 'Level' },
    { label: 'Strength', value: `${call.input.opacityPct}% (the page stays readable)` },
    { label: 'Pages', value: formatPageList(call.input.pages) },
  ],

  applyExhibitStamp: (call) => [
    { label: 'Label', value: call.input.label },
    {
      label: 'Position',
      value: POSITION_WORDS[call.input.position] ?? call.input.position,
    },
    { label: 'Pages', value: formatPageList(call.input.pages) },
  ],

  applyPageNumbers: (call) => [
    // The card's own sentence gives the real count; this row names the pattern only.
    { label: 'Format', value: 'Page N of the total' },
    {
      label: 'Position',
      value: POSITION_WORDS[call.input.position] ?? call.input.position,
    },
    { label: 'Pages', value: formatPageList(call.input.pages) },
  ],

  setBookmarks: (call) =>
    call.input.bookmarks.map((node) => ({
      label: node.title,
      value: `page ${node.page}${node.children === undefined ? '' : ` (+${node.children.length} under it)`}`,
    })),

  suggestRedactions: (call) =>
    call.input.terms.map((term) => ({ label: term.reason, value: term.text })),

  addSignatureFields: (call) => signatureLines(call.input),
};

/**
 * The expandable detail under a card's summary. An input main could not narrow
 * would never have reached a card, so a failure here is shown, not hidden.
 */
export function detailLines(name: CenturionToolName, input: unknown): DetailLine[] {
  try {
    const call = validateToolCall(name, input);
    // The lookup and the call agree on the name by construction; the cast is
    // the one place TypeScript cannot see that for itself.
    return (LINES[name] as (value: CenturionToolCall) => DetailLine[])(call);
  } catch (error) {
    return [{ label: 'Could not read the settings', value: String(error) }];
  }
}

/** The status line under a running card, before any page count has arrived. */
export const RUNNING_LABEL = 'Working on the document…';

/** The row of examples shown when tools are on and the conversation is empty. */
export const QUICK_ACTIONS: readonly string[] = [
  'Bates-stamp this production',
  'Suggest redactions',
  'Bookmark the exhibits',
];
