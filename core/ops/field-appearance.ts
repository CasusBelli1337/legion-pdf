/**
 * Redraws a form field's box after its answer changed.
 *
 * pdf-lib draws the text, but its rules for the size are not a reader's:
 * - an auto-size box of several lines gets the largest letters that fill the
 *   box, up to 500 points, so two short lines came out as one clipped word.
 *   Acrobat sets such a box at 12 points, smaller only to fit;
 * - the size it settles on is written back into the field, so an auto-size
 *   field – blank ones included – keeps that size for every later answer;
 * - a size kept further up, on a parent field or the form (/DA is inherited),
 *   is not seen and counts as auto;
 * - a box of several lines too low for even one (the party names on POS-040)
 *   gets its line hung from the top, and loses the feet of its letters.
 */

import {
  AcroTextFlags,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFString,
  PDFTextField,
  layoutMultilineText,
} from 'pdf-lib';
import type { PDFDocument, PDFField, PDFFont, PDFObject, PDFWidgetAnnotation } from 'pdf-lib';
import { LARGEST_AUTO_TEXT, isLeftoverTextSize } from '@shared/form-text-size';

const DA = PDFName.of('DA');
const PARENT = PDFName.of('Parent');
const FONT_SIZE = /(\/\S+\s+)(-?\d*\.?\d+)(\s+Tf)/;

const SMALLEST_AUTO = 4;
const AUTO_STEP = 0.5;
/** A field tree this deep is damaged (a /Parent loop), not a form. */
const MAX_DEPTH = 64;

interface Drawn {
  widget: PDFWidgetAnnotation;
  /** The font setting this box is drawn with, its size settled. */
  setting: string;
  size: number;
  /** The setting to leave behind instead of the field's own, when that was a leftover. */
  healed: string | null;
}

function textOf(value: PDFObject | undefined): string | undefined {
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined;
}

/** The /DA in force for a box: its own, else the nearest parent's, else the form's. */
function appearanceInForce(document: PDFDocument, widget: PDFDict): string | undefined {
  let node: PDFDict | undefined = widget;
  for (let depth = 0; node !== undefined && depth < MAX_DEPTH; depth += 1) {
    const own = textOf(node.lookup(DA));
    if (own !== undefined) return own;
    node = node.lookupMaybe(PARENT, PDFDict);
  }
  const form = document.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  return textOf(form?.lookup(DA));
}

/** The room pdf-lib's own drawing leaves for the text: inside the border, less a point. */
function roomIn(widget: PDFWidgetAnnotation): { width: number; height: number } {
  const { width, height } = widget.getRectangle();
  const inset = ((widget.getBorderStyle()?.getWidth() ?? 0) + 1) * 2;
  const sideways = (widget.getAppearanceCharacteristics()?.getRotation() ?? 0) % 180 !== 0;
  return sideways
    ? { width: height - inset, height: width - inset }
    : { width: width - inset, height: height - inset };
}

/** The largest size up to 12 points at which every line and word fits the box. */
export function autoSizeFor(
  text: string,
  font: PDFFont,
  room: { width: number; height: number }
): number {
  const bounds = { x: 0, y: 0, ...room };
  for (let fontSize = LARGEST_AUTO_TEXT; fontSize > SMALLEST_AUTO; fontSize -= AUTO_STEP) {
    const { lines, lineHeight } = layoutMultilineText(text, {
      alignment: 0,
      fontSize,
      font,
      bounds,
    });
    const isWide = lines.some((line) => line.width > room.width);
    if (!isWide && lines.length * lineHeight <= room.height) return fontSize;
  }
  return SMALLEST_AUTO;
}

/** The size to draw at; `leftover` when the field's own number is not to be kept. */
function sizeFor(
  field: PDFField,
  widget: PDFWidgetAnnotation,
  stated: number,
  font: PDFFont
): { size: number; leftover: boolean } {
  if (!(field instanceof PDFTextField) || !field.isMultiline()) {
    return { size: stated, leftover: false };
  }
  const room = roomIn(widget);
  const leftover = isLeftoverTextSize(stated, room.height);
  if (stated > 0 && !leftover) return { size: stated, leftover };
  return { size: autoSizeFor(field.getText() ?? '', font, room), leftover };
}

/** True for one line of text in a several-line box too low to hold a line hung from its top. */
function isCrampedLine(field: PDFField, font: PDFFont, drawn: readonly Drawn[]): boolean {
  if (!(field instanceof PDFTextField) || !field.isMultiline()) return false;
  const text = field.getText() ?? '';
  if (/[\r\n]/.test(text)) return false;
  return drawn.every(({ widget, size }) => {
    const room = roomIn(widget);
    const isLow = font.heightAtSize(size) * 1.2 > room.height;
    return isLow && size > 0 && font.widthOfTextAtSize(text, size) <= room.width;
  });
}

/** Every dictionary pdf-lib may write a size into while it draws the field. */
function settingHolders(field: PDFField): PDFDict[] {
  return [field.acroField.dict, ...field.acroField.getWidgets().map((widget) => widget.dict)];
}

/** The font setting each box is to be drawn with. */
function settle(document: PDFDocument, field: PDFField, font: PDFFont): Drawn[] {
  return field.acroField.getWidgets().map((widget) => {
    const inForce = appearanceInForce(document, widget.dict) ?? '0 g';
    const withSize = FONT_SIZE.test(inForce) ? inForce : `/Helv 0 Tf ${inForce}`;
    const stated = Number(FONT_SIZE.exec(withSize)?.[2] ?? 0);
    const { size, leftover } = sizeFor(field, widget, stated, font);
    const at = (points: number): string => withSize.replace(FONT_SIZE, `$1${points}$3`);
    return { widget, size, setting: at(size), healed: leftover ? at(0) : null };
  });
}

function drawSettled(field: PDFField, font: PDFFont, drawn: readonly Drawn[]): void {
  for (const { widget, setting } of drawn) widget.dict.set(DA, PDFString.of(setting));
  if (!(field instanceof PDFTextField) || !isCrampedLine(field, font, drawn)) {
    field.defaultUpdateAppearances(font);
    return;
  }
  // Drawn as a one-line box, which pdf-lib centres; the field itself stays as it was.
  // The flag is set underneath pdf-lib: its own setter marks the field changed,
  // and the save would draw it over again.
  field.acroField.setFlagTo(AcroTextFlags.Multiline, false);
  field.defaultUpdateAppearances(font);
  field.acroField.setFlagTo(AcroTextFlags.Multiline, true);
}

/** Draws the field's boxes in `font`, leaving its own font setting as it was. */
export function drawFieldAnswer(document: PDFDocument, field: PDFField, font: PDFFont): void {
  const before = settingHolders(field).map((dict) => [dict, dict.get(DA)] as const);
  const drawn = settle(document, field, font);
  drawSettled(field, font, drawn);
  for (const [dict, setting] of before) {
    if (setting === undefined) dict.delete(DA);
    else dict.set(DA, setting);
  }
  for (const { widget, healed } of drawn) {
    if (healed !== null) widget.dict.set(DA, PDFString.of(healed));
  }
}

/** True when every box of the field has a place on a page to be drawn in. */
export function hasBoxes(field: PDFField): boolean {
  return field.acroField.getWidgets().every((widget) => widget.dict.has(PDFName.of('Rect')));
}
