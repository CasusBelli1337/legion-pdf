/**
 * What the page-number tab remembers between sessions: the style, the Custom
 * wording, where the numbers go, their size, and the number to start at. The
 * page range is a fact about the document on screen, so it always starts
 * fresh (the same rule as ./stamp-settings).
 *
 * The Custom wording is stored as core's template (`{n}`, `{total}`), not as
 * the words the box shows, so a change to those words never strands a stored
 * setting. A store holding only a raw `template` – an older build, or a
 * hand-edited entry – is read as the preset it matches, else as Custom.
 */

import type { Alignment } from '@shared/types';
import { field, persistedSetting, storedFields } from '@renderer/lib/persisted-settings';
import {
  MAX_TEMPLATE,
  NUMBER_ALIGNMENTS,
  NUMBER_PLACEMENTS,
  PAGE_NUMBER_START,
  PAGE_NUMBER_STYLES,
  presetFor,
  toPlainWords,
  toTemplate,
  type PageNumberForm,
  type PageNumberPlacement,
  type PageNumberStyle,
} from './page-number-format';

export interface PageNumberMemory {
  style: PageNumberStyle;
  /** The Custom wording as core's template, with `{n}` and `{total}`. */
  custom: string;
  placement: PageNumberPlacement;
  alignment: Alignment;
  fontSize: number;
  startNumber: number;
}

const FONT_RANGE = { min: 6, max: 48 };
const START_RANGE = { min: 0, max: 1_000_000_000 };

/** A stored template, or null when it is missing, blank or longer than core accepts. */
function storedTemplate(fields: Record<string, unknown>, key: string): string | null {
  const value = fields[key];
  if (typeof value !== 'string') return null;
  return value.trim() === '' || value.length > MAX_TEMPLATE ? null : value;
}

function chosenWording(
  fields: Record<string, unknown>
): Pick<PageNumberMemory, 'style' | 'custom'> {
  const custom = storedTemplate(fields, 'custom') ?? '';
  const style = field.choice<PageNumberStyle | ''>(fields, 'style', PAGE_NUMBER_STYLES, '');
  // Custom with no usable wording would open on an empty box that cannot stamp.
  if (style === 'custom' && custom === '') return { style: PAGE_NUMBER_START.style, custom };
  if (style !== '') return { style, custom };
  const legacy = storedTemplate(fields, 'template');
  if (legacy === null) return { style: PAGE_NUMBER_START.style, custom };
  const preset = presetFor(legacy);
  return preset === null ? { style: 'custom', custom: legacy } : { style: preset, custom };
}

export function parsePageNumberMemory(raw: unknown): PageNumberMemory {
  const fields = storedFields(raw);
  const start = PAGE_NUMBER_START;
  const startNumber = field.number(fields, 'startNumber', start.startNumber, START_RANGE);
  return {
    ...chosenWording(fields),
    placement: field.choice(fields, 'placement', NUMBER_PLACEMENTS, start.placement),
    alignment: field.choice(fields, 'alignment', NUMBER_ALIGNMENTS, start.alignment),
    fontSize: field.number(fields, 'fontSize', start.fontSize, FONT_RANGE),
    startNumber: Math.trunc(startNumber),
  };
}

/** The tab's opening form: code defaults, with what was remembered over them. */
export function formFromMemory(memory: PageNumberMemory): PageNumberForm {
  return { ...PAGE_NUMBER_START, ...memory, custom: toPlainWords(memory.custom) };
}

export function memoryFromForm(form: PageNumberForm): PageNumberMemory {
  return {
    style: form.style,
    custom: toTemplate(form.custom),
    placement: form.placement,
    alignment: form.alignment,
    fontSize: form.fontSize,
    startNumber: form.startNumber,
  };
}

export const pageNumberMemory = persistedSetting('page-numbers', 1, parsePageNumberMemory);

export function startingPageNumberForm(): PageNumberForm {
  return formFromMemory(pageNumberMemory.read());
}

export function rememberPageNumbers(form: PageNumberForm): void {
  pageNumberMemory.write(memoryFromForm(form));
}
