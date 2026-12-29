/**
 * Where in the content stream an edit's new words go.
 *
 * In place, whenever that is safe: right where the first of the old words
 * stood, inside the same text object and the same marked content. A reader that
 * takes text in stream order — a search, a copy, a screen reader, the next
 * edit — then meets the paragraph's lines in the order they are read, and the
 * new words keep the paragraph's tag. Doing that means borrowing the text
 * state mid-stream and handing it back exactly: the face, the spacing, the pen.
 *
 * At the end of the page otherwise (a clipping path the new line would poke
 * out of, a colour that would have to change mid-object, a transform that
 * cannot be undone): drawn correctly, but read last.
 */

import { PDFName } from 'pdf-lib';
import type { PdfRect } from '@shared/types';
import { privatizePageContents } from '../stamps/page-contents';
import { operatorsFor, type Drawing } from './emit-text';
import type { PageText } from './inspect-text';
import { IDENTITY, invert, type Matrix } from './matrix';
import type { Plan } from './plan-edit';
import type { ShowEdit } from './rewrite-shows';
import type { ShowOperation } from './text-runs';
import { fromFrame } from './text-lines';

function number(value: number): string {
  return Number(value.toFixed(5)).toString();
}

/** The upright box each changed row inks, in user space. */
function boxesOf(plan: Plan): PdfRect[] {
  const size = plan.found.block.font.sizePt;
  return plan.rows.flatMap((row) => {
    const first = row.line.words[0];
    const last = row.line.words.at(-1);
    if (row.kept || first === undefined || last === undefined) return [];
    const corners = [
      fromFrame({ along: first.along, across: row.baseline - size * 0.3 }, plan.found.angle),
      fromFrame({ along: last.along + last.width, across: row.baseline + size }, plan.found.angle),
    ];
    const xs = corners.map((corner) => corner.x);
    const ys = corners.map((corner) => corner.y);
    return [
      {
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      },
    ];
  });
}

function inside(box: PdfRect, clip: PdfRect): boolean {
  return (
    box.x >= clip.x &&
    box.y >= clip.y &&
    box.x + box.width <= clip.x + clip.width &&
    box.y + box.height <= clip.y + clip.height
  );
}

/** The first show operation, in stream order, that loses a glyph to this edit. */
function firstRewritten(pageText: PageText, plan: Plan): ShowOperation | undefined {
  const indices = plan.removed.flatMap((line) => line.glyphs.map((glyph) => glyph.show));
  return indices.length === 0 ? undefined : pageText.scan.shows[Math.min(...indices)];
}

/**
 * The show operation the new text can take the place of, or null when it has
 * to go at the end of the page instead.
 */
function siteFor(pageText: PageText, plan: Plan, drawing: Drawing): ShowOperation | null {
  const show = firstRewritten(pageText, plan);
  if (show === undefined) return null;
  const { before } = show;
  // The pen is put back with a TJ number, which is measured in the size in force.
  if (before.size * before.horizontal === 0) return null;
  // A colour cannot be changed and then honestly put back inside a text object.
  if (drawing.runs.some((run) => run.color !== show.fillColor)) return null;
  if (before.clip === 'complex') return null;
  const { clip } = before;
  if (clip !== null && !boxesOf(plan).every((box) => inside(box, clip))) return null;
  return invert(before.ctm) === null ? null : show;
}

/** How far the pen had moved along its line, in unscaled text space. */
function penAlong(text: Matrix, line: Matrix): number {
  const [a, b] = line;
  const scale = a * a + b * b;
  return scale === 0 ? 0 : ((text[4] - line[4]) * a + (text[5] - line[5]) * b) / scale;
}

/** The operators that draw the runs mid-stream and leave the text state as they found it. */
function inPlace(show: ShowOperation, drawing: Drawing, toText: Matrix): string {
  const { before } = show;
  const pen = penAlong(before.text, before.line);
  const restore = [
    show.fontName === '' ? '' : `${PDFName.of(show.fontName).toString()} ${number(before.size)} Tf`,
    `${number(before.charSpacing)} Tc ${number(before.wordSpacing)} Tw`,
    `${number(before.horizontal * 100)} Tz ${number(before.rise)} Ts ${show.renderMode} Tr`,
    `${before.line.map(number).join(' ')} Tm`,
    Math.abs(pen) < 1e-6 ? '' : `[${number((-pen * 1000) / (before.size * before.horizontal))}] TJ`,
  ];
  return [
    // Writers pack operators tight ("/F2 12 Tf[<…>]TJ"): start on a line of our own.
    '',
    '0 Tc 0 Tw 100 Tz 0 Ts 0 Tr',
    operatorsFor(drawing, toText, false),
    ...restore.filter((line) => line !== ''),
    '',
  ].join('\n');
}

/**
 * Puts the drawing into the removal edits when it can go in place; returns
 * false when the caller must append it instead.
 */
export function placeInStream(
  pageText: PageText,
  plan: Plan,
  drawing: Drawing,
  edits: ShowEdit[]
): boolean {
  if (drawing.runs.length === 0) return true;
  const show = siteFor(pageText, plan, drawing);
  const edit = edits.find((candidate) => candidate.start === show?.start);
  const toText = show === null ? null : invert(show.before.ctm);
  if (show === null || edit === undefined || toText === null) return false;
  edit.text = `${inPlace(show, drawing, toText)}${edit.text}`;
  return true;
}

/** Draws the runs in a content stream of their own at the end of the page. */
export function appendToPage(pageText: PageText, drawing: Drawing): void {
  if (drawing.runs.length === 0) return;
  const { page } = pageText;
  const operators = `q\nBT\n${operatorsFor(drawing, IDENTITY, true)}\nET\nQ\n`;
  // normalize() closes whatever the page's own content left open, so this runs in plain user space.
  privatizePageContents(page);
  page.node.normalize();
  page.node.addContentStream(page.doc.context.register(page.doc.context.flateStream(operators)));
}
