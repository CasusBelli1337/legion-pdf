/**
 * Where a drag STARTS when the press is not on a word.
 *
 * An attorney's hand starts in the margin: left of the line, on the pleading
 * line number, between two lines, in the gutter of a caption. The text layer
 * is absolutely placed runs with empty paper between them, and for a press on
 * empty paper Chromium picks a text position by the order of the file – the
 * top of the page from the line-number column (ten lines selected instead of
 * two), or one letter into the line from just left of it ("efendant" for
 * "defendant"). ./text-layer-selecting already settles where such a drag ENDS;
 * this settles where it starts: the start of the line the pointer is level
 * with, the next line down when it is between two, and a word's start – never
 * its middle – when it is above or below a word.
 *
 * Chromium places its own caret as the press's default action, after every
 * listener has run, so the start is put right just after: on the next task,
 * while the selection is still a caret and no move has been handled.
 */

import { beginMarginDrag, endMarginDrag } from './margin-drag';
import { startTarget } from './text-layer-snap';
import type { SnapTarget } from './text-layer-snap';
import { TEXT_NODE, dividerBoxes, isWordSpan, wordSpans } from './word-spans';

export interface TextPoint {
  node: Node;
  offset: number;
  /** The run the point is in, for whoever needs to know which block a drag began in. */
  span: HTMLElement;
  /** Where the drag begins instead when it goes UP the page: the end of the line pressed beside. */
  goingUp?: { node: Node; offset: number };
}

/** The offset of the start of the word under `x` in a run, measured on the run's own line. */
function wordStartAt(span: HTMLElement, node: Node, x: number): number {
  const box = span.getBoundingClientRect();
  const page = span.ownerDocument;
  const caret = page.caretPositionFromPoint?.(x, (box.top + box.bottom) / 2);
  if (caret == null || caret.offsetNode !== node) return 0;
  const before = (node.textContent ?? '').slice(0, caret.offset);
  return before.length - (/\S*$/.exec(before)?.[0].length ?? 0);
}

function offsetFor(target: SnapTarget, span: HTMLElement, node: Node, x: number): number {
  if (target.edge === 'end') return (node.textContent ?? '').length;
  return target.edge === 'start' ? 0 : wordStartAt(span, node, x);
}

function endOf(span: HTMLElement | undefined): { node: Node; offset: number } | undefined {
  const node = span?.firstChild ?? null;
  if (node === null || node.nodeType !== TEXT_NODE) return undefined;
  return { node, offset: (node.textContent ?? '').length };
}

/** The text position a press at (x, y) on empty paper should start a selection from. */
export function startPoint(layer: HTMLElement, x: number, y: number): TextPoint | null {
  const spans = wordSpans(layer);
  const target = startTarget(
    spans.map((span) => span.getBoundingClientRect()),
    x,
    y,
    dividerBoxes(layer)
  );
  const span = target === null ? undefined : spans[target.index];
  const node = span?.firstChild ?? null;
  if (target === null || span === undefined || node === null || node.nodeType !== TEXT_NODE) {
    return null;
  }
  const goingUp = target.lineEnd === undefined ? undefined : endOf(spans[target.lineEnd]);
  const point = { node, offset: offsetFor(target, span, node, x), span };
  return goingUp === undefined ? point : { ...point, goingUp };
}

/** The start of the drag under way, kept until the button comes up. */
let held: TextPoint | null = null;
/** Where the button went down, until the pointer leaves that spot. */
let restingAt: { x: number; y: number } | null = null;

/** The pointer moved with the button down. Windows also reports moves that go nowhere: those are not one. */
export function noteDragMove(event: MouseEvent): void {
  if (restingAt === null) return;
  if (event.clientX !== restingAt.x || event.clientY !== restingAt.y) restingAt = null;
}

/** DOM's `Node.DOCUMENT_POSITION_PRECEDING`. */
const PRECEDING = 2;

/** True when the selection's moving end is above the pressed point in the page. */
function goesUp(point: TextPoint, selection: Selection): boolean {
  const focus = selection.focusNode;
  if (focus === null) return false;
  if (focus === point.node) return selection.focusOffset < point.offset;
  return (point.node.compareDocumentPosition(focus) & PRECEDING) !== 0;
}

/**
 * Before the pointer moves, the selection is only the caret the BROWSER placed
 * for the press, and on empty paper that can be anywhere: in a caption it was
 * the end of the case number. A selection from the line to there would be
 * taken for highlighted text being dragged away.
 */
function placeCaret(selection: Selection, start: TextPoint): void {
  if (selection.focusNode === start.node && selection.focusOffset === start.offset) return;
  selection.collapse(start.node, start.offset);
}

function holdBase(
  selection: Selection,
  start: TextPoint,
  focus: { node: Node; offset: number }
): void {
  const base = (goesUp(start, selection) ? start.goingUp : undefined) ?? start;
  if (selection.anchorNode === base.node && selection.anchorOffset === base.offset) return;
  selection.setBaseAndExtent(base.node, base.offset, focus.node, focus.offset);
}

/**
 * Puts the start of the selection where the press belongs, and puts it BACK:
 * on the first move of a drag Chromium starts the selection again from the
 * text under the pointer at that moment – one letter into the line when the
 * press was just left of it. Called after the press, and after every change
 * of the selection while the button is down.
 */
export function holdDragStart(selection: Selection | null): void {
  if (held === null || selection === null) return;
  // The page the drag began on has scrolled out of the DOM: the viewer's held selection has the start.
  if (!held.node.isConnected) {
    held = null;
    return;
  }
  const { focusNode, focusOffset } = selection;
  if (focusNode === null || selection.rangeCount === 0) {
    selection.collapse(held.node, held.offset);
    return;
  }
  if (restingAt !== null && selection.isCollapsed) placeCaret(selection, held);
  else holdBase(selection, held, { node: focusNode, offset: focusOffset });
}

/**
 * A press: when it is a plain press that missed every word, remembers where the
 * drag should start and returns it. A press on a word, a Shift+click and a
 * double-click are the browser's own.
 */
export function beginDragStart(layer: HTMLElement, event: MouseEvent): TextPoint | null {
  endDragStart();
  if (event.button !== 0 || event.shiftKey || event.detail > 1 || isWordSpan(event.target)) {
    return null;
  }
  held = startPoint(layer, event.clientX, event.clientY);
  // After the press's default action, which places the browser's own caret.
  if (held === null) return null;
  restingAt = { x: event.clientX, y: event.clientY };
  if (held.goingUp !== undefined) beginMarginDrag(held.span, event.clientX, event.clientY);
  setTimeout(() => holdDragStart(layer.ownerDocument.getSelection()), 0);
  return held;
}

/** The button came up: the selection is the attorney's again. */
export function endDragStart(): void {
  held = null;
  restingAt = null;
  endMarginDrag();
}
