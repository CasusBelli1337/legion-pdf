/**
 * Putting the typing surface exactly over a paragraph the page already has,
 * so the attorney edits the words where they sit. Pure — no React, no DOM —
 * so the arithmetic is unit tested rather than eyeballed.
 *
 * The block arrives from the engine in PDF user space with its first line's
 * baseline origin and its leading. The surface is placed so the browser's
 * first baseline falls on that origin, at the engine's leading, with the
 * paragraph's own alignment and first-line indent; text running at an angle is
 * turned about that same origin, so a sideways scan is edited sideways.
 */

import type { CSSProperties } from 'react';
import type { PageOverlayContext } from '@renderer/components/viewer';
import type { TextEditBlock, TextFontChoice } from '@shared/types';
import { familyForName } from '@shared/font-family-rules';
import { ascentPt, cssFontStack, fontHeightPt } from './font-metrics';
import { baselineInLineBox, type EditorLayout, type FontBox } from './text-geometry';

/** Room around the paragraph so a longer edit is not clipped mid-word. */
const WIDTH_SLACK_PX = 2;
/** How much wider than the paragraph the surface may grow to keep a line whole. */
const MAX_WIDENING = 1.08;

export interface BlockEditorLayout extends EditorLayout {
  /**
   * The dashed outline on screen, and what the note stays clear of: the
   * paragraph's own frame, and the lines typed past the foot of it.
   */
  frame: { left: number; top: number; width: number; height: number };
  /** Extra styling the surface needs beyond the box: indent, alignment, turn. */
  style: CSSProperties;
}

/** The built-in face that stands in for the document's font on screen. */
export function screenFontFor(block: TextEditBlock): TextFontChoice {
  const choice: TextFontChoice = {
    family: familyForName(block.font.documentFont, block.font.designFamily),
  };
  if (block.font.bold) choice.bold = true;
  if (block.font.italic) choice.italic = true;
  return choice;
}

/**
 * Where the typing surface starts along the baseline and how far its first
 * line is set in: the engine's own measure, so a line wraps here where it will
 * wrap in the file. A centred or flush-right paragraph has no indent to keep.
 */
function edgesOf(block: TextEditBlock): { left: number; firstIndent: number } {
  const angle = (block.angle * Math.PI) / 180;
  const first = block.lines[0]?.origin;
  const along = first === undefined ? 0 : first.x * Math.cos(angle) + first.y * Math.sin(angle);
  const { left } = block.measure;
  const fromLeft = block.alignment === 'left' || block.alignment === 'justify';
  const indented = fromLeft && block.lines.length > 1;
  return { left, firstIndent: indented ? Math.max(0, along - left) : 0 };
}

/**
 * Where a baseline starts on screen and which way it runs there. Asked of the
 * viewer rather than worked out from the text's own angle, because the page may
 * be turned too (`/Rotate`): a sideways page shows upright text sideways, and
 * the surface has to lie the way the words do or it is typed across them.
 */
function screenBaseline(
  context: PageOverlayContext,
  origin: { x: number; y: number },
  angle: number
): { left: number; top: number; ux: number; uy: number; turn: number } {
  const STEP = 10;
  const from = context.toLocalBox({ x: origin.x, y: origin.y, width: 0, height: 0 });
  const to = context.toLocalBox({
    x: origin.x + Math.cos(angle) * STEP,
    y: origin.y + Math.sin(angle) * STEP,
    width: 0,
    height: 0,
  });
  const dx = to.left - from.left;
  const dy = to.top - from.top;
  const length = Math.hypot(dx, dy) || 1;
  return {
    left: from.left,
    top: from.top,
    ux: dx / length,
    uy: dy / length,
    turn: (Math.atan2(dy, dx) * 180) / Math.PI,
  };
}

/**
 * How wide the surface must be so no line the page already has wraps just
 * because the screen face runs a hair wide. Only the FIRST line carries the
 * indent: counted against every line, it widened a pleading paragraph by the
 * whole indent, and the first line then took in a word the file wraps to the
 * next line ("The deposit was"), so the box no longer showed the page.
 */
function neededPx(lineWidthsPx: readonly number[], indentPx: number): number {
  return Math.max(0, ...lineWidthsPx.map((width, index) => width + (index === 0 ? indentPx : 0)));
}

type Frame = BlockEditorLayout['frame'];

function around(a: Frame, b: Frame): Frame {
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  return {
    left,
    top,
    width: Math.max(a.left + a.width, b.left + b.width) - left,
    height: Math.max(a.top + a.height, b.top + b.height) - top,
  };
}

/** Under words typed past the paragraph's foot, or they and the ones below print through each other. */
const PAPER: CSSProperties = { backgroundColor: 'white' };

function turnOf(degrees: number): string | undefined {
  return Math.abs(degrees) < 0.01 ? undefined : `rotate(${degrees}deg)`;
}

function faceStyle(font: TextFontChoice): CSSProperties {
  return {
    fontFamily: cssFontStack(font.family),
    fontWeight: font.bold === true ? 700 : 400,
    fontStyle: font.italic === true ? 'italic' : 'normal',
  };
}

export function blockEditorLayout(
  block: TextEditBlock,
  context: PageOverlayContext,
  fontBox: FontBox | null,
  grown: number,
  /** Each original line's width as the SCREEN face sets it; empty when unmeasured. */
  lineWidthsPx: readonly number[] = []
): BlockEditorLayout {
  const font = screenFontFor(block);
  const size = block.font.sizePt;
  const fontSizePx = size * context.scale;
  const lineHeightPx = block.leadingPt * context.scale;
  const ascentPx = ascentPt(font.family, size) * context.scale;
  const heightPx = fontHeightPt(font.family, size) * context.scale;
  const baseline = baselineInLineBox(fontBox, { fontSizePx, lineHeightPx, ascentPx, heightPx });
  const frame = context.toLocalBox(block.rect);
  const first = block.lines[0]?.origin ?? { x: block.rect.x, y: block.rect.y };
  const { left, firstIndent } = edgesOf(block);
  const angle = (block.angle * Math.PI) / 180;
  const along = first.x * Math.cos(angle) + first.y * Math.sin(angle);
  const baselineOnScreen = screenBaseline(context, first, angle);
  // The origin on screen, then stepped back along the baseline to the body's left edge.
  const back = (along - left) * context.scale;
  const paragraph = (block.measure.right - left) * context.scale;
  // A face that is wildly off must not double the box.
  const indentPx = firstIndent * context.scale;
  const needed = Math.min(neededPx(lineWidthsPx, indentPx), paragraph * MAX_WIDENING);
  const { ux, uy, turn } = baselineOnScreen;
  const rowsPx = lineHeightPx * Math.max(block.lines.length, 1);
  const surface = {
    left: baselineOnScreen.left - back * ux,
    top: baselineOnScreen.top - back * uy - baseline,
    width: Math.max(paragraph, needed) + WIDTH_SLACK_PX,
    height: Math.max(rowsPx, grown),
  };
  const turned = turnOf(turn);
  // More lines than the paragraph had: they lie over whatever is printed below it.
  const isSpilling = grown > rowsPx + 1;
  return {
    ...surface,
    fontSizePx,
    lineHeightPx,
    frame: isSpilling && turned === undefined ? around(frame, surface) : frame,
    style: {
      ...faceStyle(font),
      textAlign: block.alignment,
      textIndent: `${indentPx}px`,
      transformOrigin: `0 ${baseline}px`,
      transform: turned,
      whiteSpace: 'pre-wrap',
      ...(isSpilling ? PAPER : {}),
    },
  };
}
