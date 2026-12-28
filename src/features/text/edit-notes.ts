/**
 * What the editor tells the attorney about an edit, in plain English: which
 * font the words will be set in, which characters forced a change of face,
 * and whether the new text runs longer than the old. Pure, so the sentences
 * are tested rather than trusted.
 */

import type {
  PageTextBlocks,
  ReplaceTextDetail,
  TextEditBlock,
  TextFontChoice,
} from '@shared/types';
import { PRODUCT_NAME } from '@shared/product';
import { builtInChoiceFor } from '@shared/font-family-rules';
import { familyLabel } from './font-metrics';

export interface EditNote {
  kind: 'info' | 'warn' | 'error';
  text: string;
}

function quoted(characters: readonly string[]): string {
  return characters.map((character) => `"${character}"`).join(', ');
}

function standIn(block: TextEditBlock): TextFontChoice {
  return builtInChoiceFor(block.font.documentFont, block.font.designFamily);
}

/** The line shown as soon as a paragraph opens. */
export function openingNote(block: TextEditBlock): EditNote {
  const name = block.font.documentFont === '' ? 'an unnamed font' : block.font.documentFont;
  const size = `${Math.round(block.font.sizePt * 10) / 10} pt`;
  if (block.font.reusable) {
    return { kind: 'info', text: `Editing in the document's own font, ${name} ${size}.` };
  }
  return {
    kind: 'warn',
    text:
      `The document's font (${name}) cannot be reused for new words, so the words you change ` +
      `will be set in ${familyLabel(standIn(block))} ${size}. Words you leave alone keep their font.`,
  };
}

/** Why some of the new words are in a built-in face, as a clause. */
function builtInReason(block: TextEditBlock, detail: ReplaceTextDetail): string {
  const face = familyLabel(detail.builtInFont ?? standIn(block));
  return detail.missingCharacters.length > 0
    ? `the document's font cannot type ${quoted(detail.missingCharacters)}, so the words that need it are set in ${face}`
    : `the document's font cannot be reused for new words, so they are set in ${face}`;
}

function sentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** The line after a dry run of the text as typed so far. */
export function planNote(block: TextEditBlock, detail: ReplaceTextDetail): EditNote {
  const parts: string[] = [];
  if (detail.fontMode === 'built-in-font') parts.push(sentence(builtInReason(block, detail)));
  parts.push(...detail.notes);
  if (parts.length === 0) return openingNote(block);
  return {
    kind: detail.fontMode === 'built-in-font' ? 'warn' : 'info',
    text: parts.join(' '),
  };
}

/** The footer receipt once the edit has landed. */
export function editReceipt(block: TextEditBlock, detail: ReplaceTextDetail): string {
  const where = `Changed the paragraph on page ${block.page}`;
  const font =
    detail.fontMode === 'document-font'
      ? " in the document's own font"
      : `; ${builtInReason(block, detail)}`;
  const notes = detail.notes.length > 0 ? ` ${detail.notes.join(' ')}` : '';
  return `${where}${font}.${notes} Save the document to keep it.`;
}

/** What to say when a click lands on nothing editable. */
export const NOTHING_TO_EDIT =
  'There is no text at that spot. Click on a line of text to edit the paragraph it belongs to.';

const NOTHING_HERE: Record<Exclude<PageTextBlocks['uneditable'], 'none'>, string> = {
  blank:
    'Nothing to edit on this page: it has no text a computer can read (a scan without text ' +
    'recognition, or a blank page). Use Add text, or Cover and retype.',
  scan: 'Nothing to edit on this page: it is a scanned picture. Use Cover and retype instead.',
  graphic: `Nothing to edit on this page: its text is inside a graphic ${PRODUCT_NAME} cannot rewrite. Use Cover and retype instead.`,
  unreadable: `${PRODUCT_NAME} could not read this page's text for editing. Use Add text, or Cover and retype.`,
};

/** What a page with no outlines says for itself; null when it has some, or is not read yet. */
export function nothingToEditNote(found: PageTextBlocks | undefined): string | null {
  if (found === undefined || found.uneditable === 'none') return null;
  return NOTHING_HERE[found.uneditable];
}
