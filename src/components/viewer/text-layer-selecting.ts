/**
 * Keeps a mouse selection on the words the attorney dragged over.
 *
 * The text layer is a box of absolutely placed spans with empty page between
 * them. When a drag ends over that empty space (past the end of a line, in the
 * gutter between columns, in the margin) Chromium has to pick a text position
 * for a point that is in no span, and it picks one by DOM order: often the
 * last span on the page. That is the over-selection – one short line dragged a
 * little too far took the rest of the column and the next column with it.
 *
 * pdf.js's own viewer solves this with an `.endOfContent` div (its
 * TextLayerBuilder adds it; the bare TextLayer this viewer uses does not):
 * while a drag is under way the div covers the whole layer, below the spans
 * and unselectable, so a point over empty paper lands on something that is not
 * text and the selection stays where the words are. text-layer.css carries the
 * rules; this module adds the div and the `selecting` class that switches it
 * on.
 *
 * Chromium leaves the selection alone while the pointer is over the cover, so
 * a quick drag would stop wherever it last crossed a word. A drag over the
 * cover therefore ends the selection at the nearest line's end or start
 * (./text-layer-snap), as a word processor does.
 */

import { beginBlockDrag, crossIntoBlock, resetBlockDrag } from './caption-drag';
import { PAGE_RUN_SELECTOR, pageAtEdge, pageBeside } from './drag-edges';
import type { PagePoint } from './drag-edges';
import { beginDragStart, endDragStart, holdDragStart } from './drag-start';
import { selectWholeSplitWord } from './split-word';
import { endTarget } from './text-layer-snap';
import { TEXT_NODE, wordSpans } from './word-spans';

export const END_OF_CONTENT_CLASS = 'endOfContent';
export const SELECTING_CLASS = 'selecting';

/** The page run a selecting drag began in, from the press until the button comes up. */
let dragRun: Element | null = null;

/** Every mounted text layer – one document-wide listener set serves them all. */
const layers = new Set<HTMLElement>();
let stopListening: (() => void) | null = null;

function stopSelecting(): void {
  for (const layer of layers) layer.classList.remove(SELECTING_CLASS);
}

/** Layers the selection reaches stay switched on (a drag onto the next page). */
function followSelection(): void {
  const selection = document.getSelection();
  if (selection === null || selection.rangeCount === 0) {
    stopSelecting();
    return;
  }
  const range = selection.getRangeAt(0);
  for (const layer of layers) {
    layer.classList.toggle(SELECTING_CLASS, range.intersectsNode(layer));
  }
}

/** The text node and offset a drag at (x, y) should end on, if any. */
function snapPoint(
  layer: HTMLElement,
  x: number,
  y: number
): { node: Node; offset: number } | null {
  const spans = wordSpans(layer);
  const target = endTarget(
    spans.map((span) => span.getBoundingClientRect()),
    x,
    y
  );
  if (target === null) return null;
  const node = spans[target.index]?.firstChild ?? null;
  if (node === null || node.nodeType !== TEXT_NODE) return null;
  return { node, offset: target.edge === 'end' ? (node.textContent ?? '').length : 0 };
}

/** The cover was hit: end the selection at the nearest line's end or start. */
export function extendToNearestLine(layer: HTMLElement, x: number, y: number): boolean {
  const selection = layer.ownerDocument.getSelection();
  if (selection === null || selection.rangeCount === 0) return false;
  const point = snapPoint(layer, x, y);
  if (point === null) return false;
  selection.extend(point.node, point.offset);
  return true;
}

let pendingSnap = 0;

function layerOfCover(cover: Element): HTMLElement | null {
  const layer = cover.parentElement;
  return layer !== null && layers.has(layer) ? layer : null;
}

/**
 * The empty paper a drag is over, if it is over empty paper: the cover of a
 * page; past the page's edge, in the grey beside or between pages, the page
 * level with the pointer; and off the viewer altogether, the page at the edge
 * of the screen (./drag-edges). Null over a word, where the browser's own
 * answer is right.
 */
function paperUnderDrag(event: MouseEvent): PagePoint | null {
  const target = event.target instanceof Element ? event.target : null;
  if (target?.classList.contains(END_OF_CONTENT_CLASS) === true) {
    const layer = layerOfCover(target);
    return layer === null ? null : { layer, x: event.clientX, y: event.clientY };
  }
  // A press on the scrollbar is not a selection, wherever it wanders.
  if (dragRun === null) return null;
  return pageBeside(layers, event) ?? pageAtEdge(layers, dragRun, event);
}

/**
 * Runs a frame AFTER the move, never inside it. On a drag's first move
 * Chromium asks whether the mousedown point lies inside the selection, and if
 * it does it starts dragging the selected text away instead of selecting – a
 * snap made before that check created exactly such a selection.
 */
function onDragMove(event: MouseEvent): void {
  if ((event.buttons & 1) === 0) return;
  const paper = paperUnderDrag(event);
  if (paper === null) return;
  cancelAnimationFrame(pendingSnap);
  pendingSnap = requestAnimationFrame(() => extendToNearestLine(paper.layer, paper.x, paper.y));
}

/**
 * The button came up off the viewer. A pointer held still at the window's edge
 * while the pages scroll under it sends no moves, and the browser has been
 * extending the selection to the end of the DOM all the while: it is brought
 * back to the edge of the screen now, before anything reads it.
 */
function onDragEnd(event: MouseEvent): void {
  const paper = dragRun === null ? null : pageAtEdge(layers, dragRun, event);
  if (paper === null) return;
  cancelAnimationFrame(pendingSnap);
  extendToNearestLine(paper.layer, paper.x, paper.y);
}

function listen(): () => void {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let pointerDown = false;
  document.addEventListener('mousemove', onDragMove, options);
  document.addEventListener('mousedown', onPressBesidePages, options);
  document.addEventListener(
    'mousemove',
    (event) => (event.buttons & 1) !== 0 && crossIntoBlock(event.target),
    options
  );
  document.addEventListener(
    'pointerdown',
    (event) => {
      pointerDown = true;
      // A press anywhere but the selection's own menu ends the last drag's hold on a caption block.
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[role="menu"]') == null) resetBlockDrag();
    },
    { ...options, capture: true }
  );
  document.addEventListener(
    'pointerup',
    (event) => {
      pointerDown = false;
      onDragEnd(event);
      dragRun = null;
      endDragStart();
      stopSelecting();
    },
    options
  );
  window.addEventListener('blur', stopSelecting, options);
  // Only a pointer drag hit-tests empty paper; a Shift+arrow selection never
  // needs the cover, and a cover left on would swallow the next click.
  document.addEventListener(
    'selectionchange',
    () => {
      if (!pointerDown) return;
      followSelection();
      // A frame later, never inside the move (see onDragMove).
      requestAnimationFrame(() => holdDragStart(document.getSelection()));
    },
    options
  );
  return () => controller.abort();
}

/** True when the point lies on one of the rectangles a selection paints. */
export function isOnSelection(
  rects: Iterable<{ left: number; top: number; right: number; bottom: number }>,
  x: number,
  y: number
): boolean {
  for (const rect of rects) {
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return true;
  }
  return false;
}

/** The text position under a point, the way the browser itself finds it. */
function caretUnder(event: MouseEvent): { node: Node; offset: number } | null {
  const page = (event.target as Node | null)?.ownerDocument;
  const position = page?.caretPositionFromPoint?.(event.clientX, event.clientY);
  if (position != null) return { node: position.offsetNode, offset: position.offset };
  const range = page?.caretRangeFromPoint?.(event.clientX, event.clientY);
  return range == null ? null : { node: range.startContainer, offset: range.startOffset };
}

/**
 * Whether a press lands on the selection. Asked the way Chromium asks – is
 * the text position under the pointer inside the selected range – because its
 * answer is what decides whether the press drags the text; the painted
 * rectangles are the second opinion for a press between two words.
 */
function pressIsOnSelection(event: MouseEvent, selection: Selection): boolean {
  const range = selection.getRangeAt(0);
  const caret = caretUnder(event);
  if (caret !== null && range.isPointInRange(caret.node, caret.offset)) return true;
  return isOnSelection(range.getClientRects(), event.clientX, event.clientY);
}

/**
 * A press that lands ON the selection starts a new one. Chromium instead waits
 * to see whether the selected text is being dragged somewhere, so a drag begun
 * inside highlighted text selected nothing and Ctrl+C gave the old passage.
 * Nothing in a page can be dropped onto, so the old selection is let go and
 * the press selects, as it does everywhere else on the page.
 */
export function releaseSelectionUnder(event: MouseEvent, selection: Selection | null): boolean {
  if (event.button !== 0 || event.shiftKey || event.detail > 1) return false;
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return false;
  if (!pressIsOnSelection(event, selection)) return false;
  selection.removeAllRanges();
  return true;
}

/** A press that starts a selection on this page: on its text layer, or in the grey level with it. */
function beginPress(layer: HTMLElement, event: MouseEvent): void {
  dragRun = event.button === 0 ? layer.closest(PAGE_RUN_SELECTOR) : null;
  releaseSelectionUnder(event, layer.ownerDocument.getSelection());
  // A press on empty paper starts at the line it is level with; the caption block is that line's.
  const start = beginDragStart(layer, event);
  beginBlockDrag(layer, event, start?.span);
  layer.classList.add(SELECTING_CLASS);
}

/** A press in the grey beside a page is a press in that page's margin. */
function onPressBesidePages(event: MouseEvent): void {
  const beside = pageBeside(layers, event);
  if (beside !== null) beginPress(beside.layer, event);
}

/**
 * Adds the cover to a freshly drawn text layer and switches it on at the start
 * of a drag. Returns the undo, for the page's teardown.
 */
export function guardTextSelection(layer: HTMLElement): () => void {
  const cover = layer.ownerDocument.createElement('div');
  cover.className = END_OF_CONTENT_CLASS;
  layer.append(cover);
  const onMouseDown = (event: MouseEvent): void => beginPress(layer, event);
  const onDoubleClick = (): void => {
    const selection = layer.ownerDocument.getSelection();
    if (selection !== null) selectWholeSplitWord(selection, wordSpans(layer));
  };
  layer.addEventListener('mousedown', onMouseDown);
  layer.addEventListener('dblclick', onDoubleClick);
  layers.add(layer);
  stopListening ??= listen();

  return () => {
    layer.removeEventListener('mousedown', onMouseDown);
    layer.removeEventListener('dblclick', onDoubleClick);
    layer.classList.remove(SELECTING_CLASS);
    cover.remove();
    layers.delete(layer);
    if (layers.size === 0) {
      stopListening?.();
      stopListening = null;
    }
  };
}
