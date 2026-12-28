/**
 * What is armed on the page right now, in words. A tool that changes what a
 * click does must say so in more than one place – the pressed button, and this
 * line in the footer naming the tool and the way out.
 */

import type { MarkupTool, MarkupToolState } from '@renderer/features/markup/markup-tool';
import type { TextTool } from '@renderer/features/stamps/text-actions';

/** Each tool's name, and what a click on the page does while it is armed. */
type ToolHint = readonly [name: string, action: string];

const TEXT_HINTS: Record<Exclude<TextTool, 'off'>, ToolHint> = {
  edit: ['Edit text', 'click any outlined paragraph to change its words'],
  text: ['Add text', 'drag a box on the page, then type'],
  cover: ['Cover and retype', 'drag over the words to replace'],
};

const MARKUP_HINTS: Record<MarkupTool, ToolHint> = {
  highlight: [
    'Highlight',
    'drag across text. The highlight becomes part of the page; only Undo takes it off',
  ],
  comment: ['Comment', 'click the page where the note belongs'],
};

/** The ids the quick-tools bar and All tools use for each on-page text tool. */
const TEXT_TOOL_IDS: Record<Exclude<TextTool, 'off'>, string> = {
  edit: 'edit-text',
  text: 'add-text',
  cover: 'cover-text',
};

const SIGNATURE_HINT: ToolHint = ['Add a signature', 'click the page where it should sit'];

/** The on-page tool in force, by its quick-tools id, or null when a click is just a click. */
export function onPageToolId(
  markup: MarkupToolState,
  text: TextTool,
  signature = false
): string | null {
  if (signature) return 'signature';
  if (markup !== 'off') return markup;
  if (text !== 'off') return TEXT_TOOL_IDS[text];
  return null;
}

/**
 * The footer's line for the armed tool, or null when a click is just a click.
 * A locked tool says so straight after its name, where a narrow footer that
 * cuts the end of the line still shows it.
 */
export function armedToolHint(
  markup: MarkupToolState,
  text: TextTool,
  locked = false,
  signature = false
): string | null {
  const hint = signature ? SIGNATURE_HINT : toolHint(markup, text);
  if (hint === null) return null;
  const [name, action] = hint;
  return `${name}${locked ? ', kept on' : ''}: ${action} – Esc to stop`;
}

function toolHint(markup: MarkupToolState, text: TextTool): ToolHint | null {
  if (markup !== 'off') return MARKUP_HINTS[markup];
  return text !== 'off' ? TEXT_HINTS[text] : null;
}

/** True when a key press belongs to something being typed into. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (target === null || typeof target !== 'object') return false;
  const element = target as { tagName?: string; isContentEditable?: boolean };
  if (element.isContentEditable === true) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName ?? '');
}
