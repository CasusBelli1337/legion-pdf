/**
 * Keeps the held selection (./selection-model) in step with what the attorney
 * does, and draws it back onto pages as they come into the DOM.
 *
 * The browser's selection changes for two different reasons, and telling them
 * apart is the whole job: the attorney selected something, or a page scrolled
 * out of the DOM and took part of the selection with it. Only the first may
 * change what is held. So the held selection follows a mouse gesture on the
 * pages, a Shift+arrow, and Select All – and nothing else. It ends with a
 * click on a page, a change to the document's text, or `releaseSelection`.
 */

import { useEffect } from 'react';
import type { RefObject } from 'react';
import { coversRange, extendRange, rangeFromDrag, wholeDocument } from '../../lib/document-range';
import type { DocumentPosition, DocumentRange } from '../../lib/document-range';
import { pagesLoaded, textShown, type PagesRead } from '../../features/page-moves/pages-now';
import { dragSide, resetBlockDrag } from './caption-drag';
import { keepLiveSelectionInDocument } from './document-selection';
import {
  domRangeOf,
  isEditable,
  isRangeOnScreen,
  positionAt,
  positionOf,
  showRange,
} from './selection-dom';
import {
  documentSelection,
  holdSelection,
  isSelectionPinned,
  onShowSelection,
  releaseSelection,
  selectionReadOn,
} from './selection-model';

/** Keys that move the end of a selection when Shift is down. */
const EXTENDING_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

/** How long after a Shift+arrow a selection change is taken to be its doing. */
const KEY_WINDOW_MS = 150;

interface Gesture {
  /** False for a press outside the pages: it can only take the selection away. */
  onPages: boolean;
  /** Where the drag started. It outlives its page leaving the DOM. */
  anchor: DocumentPosition | null;
  /** The selection a Shift+click is extending, held from the press. */
  extending: DocumentRange | null;
  /** What the pressed page showed; null when it had not been redrawn since a change. */
  read: PagesRead | null;
  /** True once the gesture has set the held selection itself; the button coming up changes nothing. */
  settled?: boolean;
}

export interface Tracker {
  container: HTMLElement;
  docId: string;
  pageCount: number;
  gesture: Gesture | null;
  keyUntil: number;
}

/** Where a press landed: 'menu' and 'scrollbar' leave the selection alone. */
function pressPlace(tracker: Tracker, event: PointerEvent): 'ignored' | 'pages' | 'elsewhere' {
  const target = event.target instanceof Element ? event.target : null;
  if (event.button !== 0 || target?.closest('[role="menu"]') != null) return 'ignored';
  // A press on the scroll container itself is its scrollbar.
  if (target === tracker.container) return 'ignored';
  return target !== null && tracker.container.contains(target) ? 'pages' : 'elsewhere';
}

/** What the pressed page shows. Both ends have to be today's: an extension keeps its other end's word. */
function readAtPress(
  { docId }: Tracker,
  target: EventTarget | null,
  isExtending: boolean
): PagesRead | null {
  const pressed = target instanceof Element ? target.closest('[data-page]') : null;
  const shown =
    pressed === null ? null : textShown(docId, Number(pressed.getAttribute('data-page')));
  return shown !== null && isExtending ? selectionReadOn(docId) : shown;
}

/**
 * `read`, unless an end just read off the screen came from a page that still shows its
 * old text. The pages between the ends are looked at where the selection is held.
 */
function readAtBothEnds(
  { docId }: Tracker,
  { start, end }: DocumentRange,
  read: PagesRead | null
): PagesRead | null {
  const isToday = [start, end].every(({ page }) => textShown(docId, page) !== null);
  return isToday ? read : null;
}

function gestureFor(tracker: Tracker, event: PointerEvent): Gesture | null {
  const place = pressPlace(tracker, event);
  if (place === 'ignored') return null;
  if (place === 'elsewhere') return { onPages: false, anchor: null, extending: null, read: null };
  const extending = event.shiftKey ? documentSelection(tracker.docId) : null;
  const read = readAtPress(tracker, event.target, extending !== null);
  return { onPages: true, anchor: extending?.start ?? null, extending, read };
}

/** While the button is down: the held selection is the drag's start to wherever it has reached. */
function followDrag(tracker: Tracker, gesture: Gesture): void {
  const selection = globalThis.getSelection();
  gesture.anchor ??= positionOf(selection?.anchorNode ?? null, selection?.anchorOffset ?? 0);
  const onScreen = domRangeOf(selection, tracker.container);
  if (onScreen === null) return;
  gesture.anchor ??= onScreen.start;
  const read = readAtBothEnds(tracker, onScreen, gesture.read);
  holdSelection(tracker.docId, rangeFromDrag(gesture.anchor, onScreen), read);
}

/**
 * A Shift+click extends the held selection to the click, and is done here
 * rather than left to the browser. Chromium extends whatever IT last had
 * selected: after the page-number box has been used that is the box's own
 * text, so select on page 1, type 60 and Enter, Shift+click on page 60 put the
 * caret back in the box and selected nothing – and nothing said so. The same
 * click with the first page still in the DOM comes out the same either way.
 */
function shiftClick(tracker: Tracker, event: MouseEvent): void {
  const gesture = tracker.gesture;
  if (event.button !== 0 || gesture === null || gesture.extending === null) return;
  const clicked = positionAt(event.clientX, event.clientY);
  if (clicked === null) return;
  // No browser selection, and no focus handed back to a text box.
  event.preventDefault();
  const active = globalThis.document.activeElement;
  if (isEditable(active)) (active as HTMLElement).blur();
  const range = extendRange(gesture.extending, clicked);
  holdSelection(tracker.docId, range, gesture.read);
  showRange(tracker.container, range);
  gesture.settled = true;
}

/** The button came up: settle what is held, and draw back any part the DOM dropped. */
export function settle(tracker: Tracker, gesture: Gesture): void {
  if (gesture.onPages) settleOnPages(tracker, gesture);
  else settleElsewhere(tracker);
}

/** A press outside the pages only takes the selection away: when it selected something there. */
function settleElsewhere(tracker: Tracker): void {
  const selection = globalThis.getSelection();
  const elsewhere =
    selection !== null &&
    !selection.isCollapsed &&
    domRangeOf(selection, tracker.container) === null;
  if (elsewhere) releaseSelection(tracker.docId);
}

function settleOnPages(tracker: Tracker, gesture: Gesture): void {
  if (gesture.settled === true) return;
  const onScreen = domRangeOf(globalThis.getSelection(), tracker.container);
  if (onScreen === null) {
    releaseSelection(tracker.docId);
    return;
  }
  const spanned = gesture.anchor === null ? onScreen : rangeFromDrag(gesture.anchor, onScreen);
  // A drag kept to one block of a caption stays kept to it when it is read from the file.
  const only = dragSide();
  const range = only === null ? spanned : { ...spanned, only };
  holdSelection(tracker.docId, range, readAtBothEnds(tracker, onScreen, gesture.read));
  if (!coversRange(onScreen, range)) showRange(tracker.container, range);
}

/**
 * The browser's selection went empty with no gesture on the pages: something
 * BORROWED it. The page-number box takes the caret and gives nothing back when
 * Enter blurs it, so the passage selected on page 1 was gone by the time the
 * attorney reached page 60 to Shift+click. The held selection stays, and is
 * drawn again once no text box has the caret. Whatever means to clear it says
 * so (`releaseSelection`), or the attorney clicks on a page.
 */
function redrawIfBorrowed(tracker: Tracker): void {
  const held = documentSelection(tracker.docId);
  if (held === null || isSelectionPinned()) return;
  const selection = globalThis.getSelection();
  const empty = selection === null || selection.isCollapsed;
  if (empty && isRangeOnScreen(tracker.container, held)) showRange(tracker.container, held);
}

export function onSelectionChange(tracker: Tracker): void {
  if (keepLiveSelectionInDocument(tracker.container) === 'whole') {
    resetBlockDrag();
    holdSelection(tracker.docId, wholeDocument(tracker.pageCount), pagesLoaded(tracker.docId));
    return;
  }
  if (tracker.gesture?.onPages === true) {
    if (tracker.gesture.settled !== true) followDrag(tracker, tracker.gesture);
    return;
  }
  if (performance.now() < tracker.keyUntil) {
    const range = domRangeOf(globalThis.getSelection(), tracker.container);
    const read = range && readAtBothEnds(tracker, range, textShown(tracker.docId, range.end.page));
    holdSelection(tracker.docId, range, read);
    return;
  }
  redrawIfBorrowed(tracker);
}

function redraw(tracker: Tracker): void {
  const held = documentSelection(tracker.docId);
  if (held !== null && tracker.gesture === null) showRange(tracker.container, held);
}

function listen(tracker: Tracker): () => void {
  const controller = new AbortController();
  const options = { signal: controller.signal, capture: true };
  const page = globalThis.document;
  page.addEventListener(
    'pointerdown',
    (event) => (tracker.gesture = gestureFor(tracker, event)),
    options
  );
  page.addEventListener('mousedown', (event) => shiftClick(tracker, event), options);
  page.addEventListener(
    'pointerup',
    () => {
      const gesture = tracker.gesture;
      tracker.gesture = null;
      // A frame later the browser has settled the selection the gesture made.
      if (gesture !== null) requestAnimationFrame(() => settle(tracker, gesture));
    },
    options
  );
  page.addEventListener(
    'keydown',
    (event) => {
      if (event.shiftKey && EXTENDING_KEYS.has(event.key) && !isEditable(event.target)) {
        tracker.keyUntil = performance.now() + KEY_WINDOW_MS;
      }
    },
    options
  );
  page.addEventListener('selectionchange', () => onSelectionChange(tracker), options);
  const stopRedraw = onShowSelection(() => redraw(tracker));
  return () => {
    controller.abort();
    stopRedraw();
    releaseSelection(tracker.docId);
  };
}

/**
 * `textKey` is anything that changes when the document's text does (its pdfjs
 * document): positions held against the old text mean nothing in the new.
 */
export function useDocumentSelection(
  scrollRef: RefObject<HTMLElement | null>,
  docId: string | null,
  pageCount: number,
  textKey: unknown
): void {
  useEffect(() => {
    const container = scrollRef.current;
    if (container === null || docId === null) return;
    return listen({ container, docId, pageCount, gesture: null, keyUntil: 0 });
  }, [scrollRef, docId, pageCount, textKey]);
}
