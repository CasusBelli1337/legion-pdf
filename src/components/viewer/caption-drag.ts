/**
 * A drag that starts in one block of a side-by-side pair stays in that block.
 *
 * A caption typed row by row puts the title's words between the parties' lines
 * in the file's order, and the browser selects in that order: a drag down the
 * parties lit up, and copied, the title too. So while a drag is under way the
 * OTHER block of the pair cannot be selected – until the pointer enters it,
 * which is the attorney saying both blocks are wanted. What is highlighted is
 * what is copied, either way; nothing is guessed afterwards.
 *
 * The selection lane says which runs are which block (`data-block`,
 * `data-side`, stamped by ./text-layer-roles), and reads `dragSide()` when the
 * drag ends so a selection that runs past the screen keeps to the block too.
 */

import type { BlockSide } from '../../lib/document-range';
import { BLOCK_ATTRIBUTE, PAGE_ATTRIBUTE, SIDE_ATTRIBUTE } from './text-layer-roles';

/** On the runs of the block a drag is being kept out of (./text-layer.css). */
export const HELD_OUT_CLASS = 'heldOut';

let kept: BlockSide | null = null;
let heldOut: Element[] = [];

function numberOf(element: Element, name: string): number {
  return Number.parseInt(element.getAttribute(name) ?? '', 10);
}

/** The block side a run belongs to, or null for ordinary text and for a caption's marks. */
export function blockSideOf(element: Element | null): BlockSide | null {
  const side = element?.getAttribute(SIDE_ATTRIBUTE);
  if (element == null || (side !== 'left' && side !== 'right')) return null;
  const page = numberOf(element, PAGE_ATTRIBUTE);
  const block = numberOf(element, BLOCK_ATTRIBUTE);
  return Number.isFinite(page) && Number.isFinite(block) ? { page, block, side } : null;
}

function letGo(): void {
  for (const span of heldOut) span.classList.remove(HELD_OUT_CLASS);
  heldOut = [];
}

/** A press: when it lands in one block of a pair, the other block is held out of the drag. */
export function beginBlockDrag(layer: HTMLElement, event: MouseEvent, origin?: Element): void {
  resetBlockDrag();
  if (event.button !== 0 || event.shiftKey) return;
  // `origin`: the run a press on empty paper was snapped to (./drag-start).
  const pressed = blockSideOf(origin ?? (event.target instanceof Element ? event.target : null));
  if (pressed === null) return;
  kept = pressed;
  const other = pressed.side === 'left' ? 'right' : 'left';
  heldOut = [
    ...layer.querySelectorAll(
      `[${BLOCK_ATTRIBUTE}="${pressed.block}"][${SIDE_ATTRIBUTE}="${other}"]`
    ),
  ];
  for (const span of heldOut) span.classList.add(HELD_OUT_CLASS);
}

/** The pointer moved with the button down: entering the held-out block lets it into the drag. */
export function crossIntoBlock(target: unknown): void {
  const entered = heldOut.length > 0 && heldOut.includes(target as Element);
  if (!entered) return;
  letGo();
  kept = null;
}

/**
 * Forget the last drag: every run can be selected again. The other block stays
 * held out until now, not just until the button comes up – the browser's
 * selection runs through it in the file's order, and letting go at once would
 * light it up the moment the drag ended.
 */
export function resetBlockDrag(): void {
  letGo();
  kept = null;
}

/** True for a run the current selection was kept out of. */
export function isHeldOut(span: Element): boolean {
  return span.classList.contains(HELD_OUT_CLASS);
}

/** The one block the last drag was kept to, or null when it was not kept to one. */
export function dragSide(): BlockSide | null {
  return kept;
}
