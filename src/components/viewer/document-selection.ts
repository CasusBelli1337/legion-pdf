/**
 * A selection that spills out of the document is cut back to the document.
 *
 * Select All (Ctrl+A) selects the whole window: the toolbar, the tool panel and
 * the pages. Copy then put the panel's words on the clipboard beside the
 * document's – and after a redaction the panel is the redaction report, which
 * quotes the very words that were just destroyed (Lane 17 live QA: the redacted
 * term came back in text/plain and text/html). An attorney who selects all and
 * pastes into an email means the document, so that is what stays selected.
 *
 * Only a selection that touches the page run AND reaches outside it is cut
 * back. One that lies wholly in a panel (a receipt, a Centurion answer) was
 * selected on purpose and is left alone.
 */

/** The part of a DOM `Range` the cut needs. */
export interface RangeLike {
  compareBoundaryPoints(how: number, other: RangeLike): number;
  startContainer: unknown;
  startOffset: number;
  endContainer: unknown;
  endOffset: number;
}

/** The part of a DOM `Selection` the cut needs. */
export interface SpillSelection {
  readonly isCollapsed: boolean;
  readonly rangeCount: number;
  readonly anchorNode: unknown;
  readonly focusNode: unknown;
  containsNode(node: never, allowPartialContainment?: boolean): boolean;
  getRangeAt(index: number): RangeLike;
  setBaseAndExtent(
    anchorNode: never,
    anchorOffset: number,
    focusNode: never,
    focusOffset: number
  ): void;
}

export interface PageRun {
  contains(node: never): boolean;
}

/** DOM's `Range.START_TO_START` and `Range.END_TO_END`. */
const START_TO_START = 0;
const END_TO_END = 2;

/** True when the selection touches the page run and has an end outside it. */
export function spillsOutOfDocument(
  selection: SpillSelection | null,
  container: PageRun | null
): boolean {
  if (selection === null || container === null) return false;
  if (selection.isCollapsed || selection.rangeCount === 0) return false;
  const { anchorNode, focusNode } = selection;
  if (anchorNode === null || focusNode === null) return false;
  const inside = container.contains(anchorNode as never) && container.contains(focusNode as never);
  return !inside && selection.containsNode(container as never, true);
}

/**
 * Cuts a spilling selection back to what lies inside the page run. `whole` is a
 * range over the page run's contents. Returns true when the selection changed.
 */
export function keepSelectionInDocument(
  selection: SpillSelection | null,
  container: PageRun | null,
  whole: RangeLike
): boolean {
  if (selection === null || !spillsOutOfDocument(selection, container)) return false;
  const range = selection.getRangeAt(0);
  const startsBefore = range.compareBoundaryPoints(START_TO_START, whole) < 0;
  const endsAfter = range.compareBoundaryPoints(END_TO_END, whole) > 0;
  const start = startsBefore ? whole : range;
  const end = endsAfter ? whole : range;
  selection.setBaseAndExtent(
    start.startContainer as never,
    start.startOffset,
    end.endContainer as never,
    end.endOffset
  );
  return true;
}

/**
 * True when the selection takes in the whole page run and more: Select All.
 * A drag that merely strays into a panel starts or ends inside the pages.
 */
export function selectsWholeDocument(
  selection: SpillSelection | null,
  container: PageRun | null,
  whole: RangeLike
): boolean {
  if (selection === null || !spillsOutOfDocument(selection, container)) return false;
  const range = selection.getRangeAt(0);
  return (
    range.compareBoundaryPoints(START_TO_START, whole) <= 0 &&
    range.compareBoundaryPoints(END_TO_END, whole) >= 0
  );
}

/** What a cut-back did: nothing, trimmed a stray end, or kept the whole document selected. */
export type SpillCut = 'none' | 'trimmed' | 'whole';

/** The live wiring: the window's selection against the viewer's scroll container. */
export function keepLiveSelectionInDocument(container: HTMLElement | null): SpillCut {
  if (container === null) return 'none';
  const selection = globalThis.getSelection();
  if (!spillsOutOfDocument(selection, container)) return 'none';
  const whole = globalThis.document.createRange();
  whole.selectNodeContents(container);
  const all = selectsWholeDocument(selection, container, whole);
  if (!keepSelectionInDocument(selection, container, whole)) return 'none';
  return all ? 'whole' : 'trimmed';
}
