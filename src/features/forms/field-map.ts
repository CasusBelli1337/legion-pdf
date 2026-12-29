/**
 * Pure translation between the three shapes a form value wears: pdf.js's
 * per-widget annotationStorage entries (keyed by widget id like "311R"), this
 * lane's per-FIELD edits (keyed by the AcroForm name pdf-lib fills by), and
 * the original values already in the bytes. Everything here is testable with
 * plain objects; nothing touches pdf.js itself.
 */

import { LARGEST_AUTO_TEXT, isLeftoverTextSize } from '@shared/form-text-size';

/** The slice of a pdf.js `getFieldObjects()` entry this lane reads. */
export interface RawFieldObject {
  id: string;
  type?: string;
  value?: unknown;
  exportValues?: unknown;
  editable?: boolean;
}

export type WidgetKind = 'text' | 'checkbox' | 'radio' | 'choice';

/** One fillable widget, with its field name and its as-saved value. */
export interface FormWidget {
  name: string;
  id: string;
  kind: WidgetKind;
  /** The on-state export value; checkbox and radio widgets only. */
  exportValue: string | null;
  /** What the bytes already say, in the edit shape — the "unchanged" baseline. */
  original: string | boolean;
}

const KINDS: Readonly<Record<string, WidgetKind>> = {
  text: 'text',
  checkbox: 'checkbox',
  radiobutton: 'radio',
  combobox: 'choice',
  listbox: 'choice',
};

function widgetOf(name: string, raw: RawFieldObject): FormWidget | null {
  const kind = KINDS[raw.type ?? ''];
  if (kind === undefined || raw.editable === false) return null;
  const exportValue = typeof raw.exportValues === 'string' ? raw.exportValues : null;
  const original =
    kind === 'checkbox' || kind === 'radio'
      ? raw.value === exportValue && exportValue !== null
      : typeof raw.value === 'string'
        ? raw.value
        : '';
  return { name, id: raw.id, kind, exportValue, original };
}

/** Every fillable widget in a `getFieldObjects()` result, in document order. */
export function widgetsOf(fieldObjects: Readonly<Record<string, RawFieldObject[]>>): FormWidget[] {
  return Object.entries(fieldObjects).flatMap(([name, rawList]) =>
    rawList.map((raw) => widgetOf(name, raw)).filter((widget) => widget !== null)
  );
}

/** How many distinct fillable fields the widgets add up to. */
export function fieldNameCount(widgets: readonly FormWidget[]): number {
  return new Set(widgets.map((widget) => widget.name)).size;
}

/**
 * The annotationStorage entries that make pdf.js's inputs show the pending
 * edits — run against a fresh document proxy so typed answers survive the
 * byte swap every edit op causes.
 */
export function storageSeeds(
  widgets: readonly FormWidget[],
  edits: Readonly<Record<string, string | boolean>>
): Array<[string, { value: string | boolean }]> {
  const seeds: Array<[string, { value: string | boolean }]> = [];
  for (const widget of widgets) {
    const edit = edits[widget.name];
    if (edit === undefined) continue;
    if (widget.kind === 'radio') {
      seeds.push([widget.id, { value: edit === widget.exportValue }]);
    } else if (widget.kind === 'checkbox') {
      seeds.push([widget.id, { value: edit === true }]);
    } else {
      seeds.push([widget.id, { value: String(edit) }]);
    }
  }
  return seeds;
}

function foldOne(
  widget: FormWidget,
  value: unknown,
  edits: Record<string, string | boolean>,
  keepOriginal: boolean
): void {
  const original = keepOriginal ? undefined : widget.original;
  if (widget.kind === 'checkbox') {
    const checked = value === true;
    if (checked !== original) edits[widget.name] = checked;
  } else if (widget.kind === 'radio') {
    // Only the selected widget names the group's value; false entries are
    // pdf.js clearing the siblings.
    if (value === true && original !== true && widget.exportValue !== null) {
      edits[widget.name] = widget.exportValue;
    }
  } else if (typeof value === 'string' && value !== original) {
    edits[widget.name] = value;
  }
}

/**
 * Read every widget's storage entry back into per-field edits, dropping
 * values that match what the bytes already say — so "pending edits" stays an
 * honest count for the badge and the close guard.
 */
export function foldStorage(
  widgets: readonly FormWidget[],
  read: (id: string) => { value?: unknown } | undefined,
  writing: Readonly<Record<string, string | boolean>> = {}
): Record<string, string | boolean> {
  const edits: Record<string, string | boolean> = {};
  for (const widget of widgets) {
    const entry = read(widget.id);
    // Reverting to the old bytes while a different answer is being written is itself an edit.
    if (entry !== undefined && 'value' in entry) {
      foldOne(widget, entry.value, edits, Object.hasOwn(writing, widget.name));
    }
  }
  return edits;
}

/** The slice of a pdf.js widget annotation that decides how its box is shown. */
export interface ShownWidget {
  id: string;
  rect?: number[];
  multiLine?: boolean;
  /** The words in the box's saved drawing, line by line. */
  textContent?: string[] | null;
  defaultAppearanceData?: { fontSize: number };
}

/**
 * The widget as the page is to show it. pdf.js prefers the words of the box's
 * saved DRAWING to the answer it was handed, so after any change that redraws
 * the page – a watermark, a new zoom – a typed answer went back to the old one.
 * The drawing is worth reading only for what a value lacks (a date or an amount
 * the form formatted); in a box of several lines it would also turn every line
 * wrap into a line break the attorney never typed.
 */
export function shownWidget<T extends ShownWidget>(widget: T, isTyped: boolean): T {
  const shown = { ...widget };
  if (isTyped || widget.multiLine === true) shown.textContent = null;
  const { defaultAppearanceData: look, rect } = widget;
  if (widget.multiLine !== true || look === undefined || rect === undefined) return shown;
  const height = Math.abs((rect[3] ?? 0) - (rect[1] ?? 0));
  if (look.fontSize === 0 || isLeftoverTextSize(look.fontSize, height)) {
    shown.defaultAppearanceData = { ...look, fontSize: LARGEST_AUTO_TEXT };
  }
  return shown;
}
