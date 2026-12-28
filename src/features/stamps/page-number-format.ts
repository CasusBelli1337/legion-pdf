/**
 * How the page numbers read, in the attorney's terms.
 *
 * Core stamps from a template with `{n}` and `{total}` codes. No attorney will
 * guess those, so the panel offers styles named by what they look like
 * ("Page 1 of 12"), and a Custom box where the number and the total show as
 * plain words – `[page number]`, `[total pages]`. The codes exist only at the
 * edges: the template sent to core, and the template remembered on disk.
 */

import type { Alignment } from '@shared/types';

export type PageNumberPlacement = 'header' | 'footer';
export type PresetStyle = 'page' | 'count' | 'page-count' | 'dashes';
export type PageNumberStyle = PresetStyle | 'custom';

export const PAGE_NUMBER_PRESETS: readonly { style: PresetStyle; template: string }[] = [
  { style: 'page', template: 'Page {n}' },
  { style: 'count', template: '{n} of {total}' },
  { style: 'page-count', template: 'Page {n} of {total}' },
  { style: 'dashes', template: '- {n} -' },
];

export const PAGE_NUMBER_STYLES: readonly PageNumberStyle[] = [
  ...PAGE_NUMBER_PRESETS.map((preset) => preset.style),
  'custom',
];

export const NUMBER_PLACEMENTS: readonly PageNumberPlacement[] = ['header', 'footer'];
export const NUMBER_ALIGNMENTS: readonly Alignment[] = ['left', 'center', 'right'];

/** What the Custom box shows where core's `{n}` and `{total}` go. */
export const PAGE_WORDS = '[page number]';
export const TOTAL_WORDS = '[total pages]';

/** core/stamps/page-numbers refuses a longer template; the panel says so first, in words. */
export const MAX_TEMPLATE = 64;

export interface PageNumberForm {
  style: PageNumberStyle;
  /** The Custom box as the attorney reads it, with `[page number]` and `[total pages]`. */
  custom: string;
  placement: PageNumberPlacement;
  alignment: Alignment;
  fontSize: number;
  margin: number;
  startNumber: number;
  range: string;
}

export const PAGE_NUMBER_START: PageNumberForm = {
  style: 'page-count',
  custom: '',
  placement: 'footer',
  alignment: 'center',
  fontSize: 10,
  margin: 36,
  startNumber: 1,
  range: 'all',
};

/**
 * The page-number template, filled in. The same substitution core/stamps runs,
 * so what the panel previews is character-for-character what gets drawn.
 */
export function renderPageNumber(template: string, current: number, total: number): string {
  return template.replaceAll('{n}', String(current)).replaceAll('{total}', String(total));
}

export function toPlainWords(template: string): string {
  return template.replaceAll('{n}', PAGE_WORDS).replaceAll('{total}', TOTAL_WORDS);
}

/** Case does not matter, so "[Page Number]" typed by hand still counts. */
export function toTemplate(words: string): string {
  return words.replace(/\[page number\]/gi, '{n}').replace(/\[total pages\]/gi, '{total}');
}

export function presetTemplate(style: PresetStyle): string {
  return PAGE_NUMBER_PRESETS.find((preset) => preset.style === style)?.template ?? '';
}

/** The preset a template is exactly, or null for anything else. */
export function presetFor(template: string): PresetStyle | null {
  return PAGE_NUMBER_PRESETS.find((preset) => preset.template === template)?.style ?? null;
}

/** The template core gets for this form. */
export function formTemplate(form: Pick<PageNumberForm, 'style' | 'custom'>): string {
  return form.style === 'custom' ? toTemplate(form.custom) : presetTemplate(form.style);
}

/** What a choice in the chooser is called: a preset reads as it will on the first page. */
export function styleLabel(style: PageNumberStyle, first: number, last: number): string {
  return style === 'custom' ? 'Custom' : renderPageNumber(presetTemplate(style), first, last);
}

/**
 * Picking a style. An empty Custom box starts from the style that was showing,
 * so the attorney edits "Page [page number] of [total pages]" rather than
 * building it from nothing.
 */
export function pickStyle(form: PageNumberForm, style: PageNumberStyle): PageNumberForm {
  if (style !== 'custom' || form.custom.trim() !== '') return { ...form, style };
  return { ...form, style, custom: toPlainWords(formTemplate(form)) };
}

/** Why the Custom wording cannot be stamped yet, or null when it can. */
export function customProblem(words: string): string | null {
  const template = toTemplate(words);
  if (template.trim() === '') return 'Type what each page should say.';
  if (!template.includes('{n}')) {
    return 'Add the page number: click "Page number" where it should go.';
  }
  if (template.length > MAX_TEMPLATE) return 'This is too long for a page number. Shorten it.';
  return null;
}

export function formProblem(form: Pick<PageNumberForm, 'style' | 'custom'>): string | null {
  return form.style === 'custom' ? customProblem(form.custom) : null;
}

/** What the first and last numbered pages will read: "Page 1 of 12 … Page 12 of 12". */
export function previewLine(template: string, first: number, last: number): string {
  const opening = renderPageNumber(template, first, last);
  return first === last ? opening : `${opening} … ${renderPageNumber(template, last, last)}`;
}

export interface CaretEdit {
  text: string;
  caret: number;
}

const WORD_BEFORE = /[\p{L}\p{N}\]]/u;
const WORD_AFTER = /[\p{L}\p{N}[]/u;

/**
 * Puts a placeholder where the caret is (over any selection). A space goes
 * between it and a word it would otherwise touch: "Page" then Page number
 * gives "Page [page number]", which stamps "Page 1", not "Page1".
 */
export function insertAtCaret(
  text: string,
  insert: string,
  start: number | null,
  end: number | null
): CaretEdit {
  const from = clampCaret(start ?? text.length, text.length);
  const to = Math.max(from, clampCaret(end ?? from, text.length));
  const before = text.slice(0, from);
  const after = text.slice(to);
  const lead = WORD_BEFORE.test(before.slice(-1)) ? ' ' : '';
  const trail = WORD_AFTER.test(after.slice(0, 1)) ? ' ' : '';
  const piece = `${lead}${insert}${trail}`;
  return { text: `${before}${piece}${after}`, caret: before.length + piece.length };
}

function clampCaret(at: number, length: number): number {
  return Math.min(Math.max(0, Math.trunc(at)), length);
}
