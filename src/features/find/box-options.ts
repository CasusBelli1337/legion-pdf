/**
 * The find box's dropdown, as data: which rows it offers for what was typed,
 * where the highlight starts and how the arrow keys move it, and what each key
 * means. Pure, so the rules are tested rather than argued about.
 *
 * The rule that matters most: with a document open and no tool highlighted,
 * Enter is the text search it has always been – type, Enter, Enter, Enter
 * through the hits. A tool is opened only by choosing it (arrows or a click).
 */

import type { ToolEntry } from '../../app/tool-catalog';
import { isModified, type FindKey } from './find-keys';

/** The list's element id, which the box names in aria-controls. */
export const LIST_ID = 'find-box-list';

/** Each row's id, so the box can name the highlighted one to a screen reader. */
export function optionId(index: number): string {
  return `find-box-option-${index}`;
}

/** A short list: the box is for reaching a tool by name, not for browsing. */
export const MAX_TOOLS = 6;

export type BoxOption = { kind: 'tool'; tool: ToolEntry; enabled: boolean } | { kind: 'text' };

/** Matches in a tool's name come before matches in what it does. */
export function rankTools(query: string, tools: readonly ToolEntry[]): ToolEntry[] {
  const needle = query.trim().toLowerCase();
  const inTitle = (tool: ToolEntry): boolean => tool.title.toLowerCase().includes(needle);
  return [...tools.filter(inTitle), ...tools.filter((tool) => !inTitle(tool))].slice(0, MAX_TOOLS);
}

/** The rows: matching tools, then (with a document open) the search of its text. */
export function boxOptions(
  query: string,
  matchingTools: readonly ToolEntry[],
  hasDocument: boolean
): BoxOption[] {
  if (query.trim() === '') return [];
  const tools: BoxOption[] = rankTools(query, matchingTools).map((tool) => ({
    kind: 'tool',
    tool,
    enabled: hasDocument || !tool.needsDocument,
  }));
  return hasDocument ? [...tools, { kind: 'text' }] : tools;
}

function isUsable(option: BoxOption): boolean {
  return option.kind === 'text' || option.enabled;
}

/**
 * Nothing is highlighted while a document is open, so Enter searches its text.
 * With nothing open there is no text to search, so Enter opens the first tool.
 */
export function initialHighlight(options: readonly BoxOption[], hasDocument: boolean): number {
  if (hasDocument) return -1;
  return options.findIndex(isUsable);
}

/** Up and Down walk the rows that can be chosen, wrapping at both ends. */
export function moveHighlight(
  current: number,
  direction: 1 | -1,
  options: readonly BoxOption[]
): number {
  const usable = options.flatMap((option, index) => (isUsable(option) ? [index] : []));
  if (usable.length === 0) return -1;
  const at = usable.indexOf(current);
  const next = at < 0 ? (direction === 1 ? 0 : usable.length - 1) : at + direction;
  return usable[(next + usable.length) % usable.length] ?? -1;
}

export type BoxAction =
  | 'open-tool'
  | 'search'
  | 'next'
  | 'previous'
  | 'highlight-next'
  | 'highlight-previous'
  /** Shut the list and stay in the box: the first Esc. */
  | 'close-list'
  /** Leave the box for the pages, shutting the hit strip: Esc with no list showing. */
  | 'close'
  | null;

export interface BoxContext {
  /** The dropdown is showing. */
  isOpen: boolean;
  highlighted: BoxOption | null;
  /** A document is open and something is typed. */
  canSearch: boolean;
  /** The hits on screen are for exactly what is typed, and there are some. */
  hasHitsForQuery: boolean;
  /** Any hits on screen: with the dropdown shut, the arrows walk them (as before). */
  hasHits: boolean;
}

function arrowAction(down: boolean, context: BoxContext): BoxAction {
  if (context.isOpen) return down ? 'highlight-next' : 'highlight-previous';
  if (context.hasHits) return down ? 'next' : 'previous';
  return null;
}

function enterAction(event: FindKey, context: BoxContext): BoxAction {
  const option = context.highlighted;
  if (option?.kind === 'tool') return option.enabled ? 'open-tool' : null;
  if (!context.canSearch) return null;
  if (!context.hasHitsForQuery) return 'search';
  return event.shiftKey === true ? 'previous' : 'next';
}

export function boxKeyAction(event: FindKey, context: BoxContext): BoxAction {
  if (isModified(event)) return null;
  // As in a browser's address bar: Esc takes back the list first, then the box.
  if (event.key === 'Escape') return context.isOpen ? 'close-list' : 'close';
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    return arrowAction(event.key === 'ArrowDown', context);
  }
  if (event.key === 'Enter') return enterAction(event, context);
  return null;
}

/** How many hits the words have, counted while the attorney types. */
export interface MatchPreview {
  /** Exactly as typed: the count is for the search Enter would run. */
  query: string;
  /** Null while the count is still running. */
  count: number | null;
  /** "Page 37 of 214" while it runs. */
  progress: string | null;
}

/** Shorter words than this are not counted as they are typed; Enter still searches them. */
export const PREVIEW_MIN_LENGTH = 2;

export function textRowLabel(
  query: string,
  preview: MatchPreview | null
): { title: string; hint: string } {
  const quoted = `"${query.trim()}"`;
  if (preview === null || preview.query !== query) {
    return { title: `Find ${quoted} in this document`, hint: 'Press Enter' };
  }
  if (preview.count === null) {
    return { title: `Searching for ${quoted}`, hint: preview.progress ?? '' };
  }
  if (preview.count === 0) {
    return { title: `No matches for ${quoted}`, hint: 'Check the spelling, or try fewer words' };
  }
  const noun = preview.count === 1 ? 'match' : 'matches';
  return { title: `${preview.count} ${noun} for ${quoted}`, hint: 'Enter to step through them' };
}
