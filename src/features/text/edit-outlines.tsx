/**
 * What the Edit tool draws on a page before anything is clicked: a thin grey
 * dashed box around every paragraph that can be edited, so the attorney can
 * see what is clickable instead of finding out by trying.
 *
 * The grey is black at part strength, not a theme colour: the outlines sit on
 * the page, and the page is paper-white in both themes (the same reasoning as
 * the white behind the editor). Brand colour is kept for the one paragraph
 * that is actually open.
 *
 * Each box is a button that opens ITS paragraph — it hands over the anchor the
 * engine gave it rather than the mouse position, so the paragraph that opens is
 * the one that was outlined, never a neighbour the click happened to be nearer.
 */

import { useEffect } from 'react';
import type { Box, ClientPoint, PageOverlayContext } from '@renderer/components/viewer';
import type { PdfPoint, PdfRect, TextBlockOutline } from '@shared/types';
import { nothingToEditNote } from './edit-notes';
import { spaceOutlines } from './outline-boxes';
import type { EditOutlines } from './use-edit-outlines';

/** Screen room between the words and the dashes around them, where neighbours leave it. */
const PAD_PX = 3;
/** The least clear space between two outlines, so two boxes never read as one. */
const GAP_PX = 2;

function Outline({
  box,
  block,
  onOpen,
}: {
  box: Box;
  block: TextBlockOutline;
  onOpen(at: PdfPoint, clicked: ClientPoint): void;
}) {
  return (
    <button
      type="button"
      data-edit-outline
      aria-label="Edit this paragraph"
      title="Click to edit this text"
      onClick={(event) => onOpen(block.anchor, { x: event.clientX, y: event.clientY })}
      className="pointer-events-auto absolute cursor-text rounded-xs border border-dashed border-black/35 bg-transparent transition-colors duration-150 hover:border-black/70 hover:bg-black/5 focus-visible:border-black/70 focus-visible:outline-none"
      style={{
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      }}
    />
  );
}

export interface EditOutlineLayerProps {
  context: PageOverlayContext;
  outlines: EditOutlines;
  /** The paragraph that is open in the editor, which wears the editor's frame instead. */
  open?: PdfRect | null;
  /** `at` opens the paragraph; `clicked` is where the mouse was, in viewport pixels. */
  onOpen(page: number, at: PdfPoint, clicked: ClientPoint): void;
}

/** Whether an outline is the box of the paragraph already open. */
function isOpen(block: TextBlockOutline, open: PdfRect | null | undefined): boolean {
  if (open === null || open === undefined) return false;
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.5;
  return (
    near(block.rect.x, open.x) && near(block.rect.y, open.y) && near(block.rect.width, open.width)
  );
}

export function EditOutlineLayer({ context, outlines, open, onOpen }: EditOutlineLayerProps) {
  const { page } = context;
  const { want } = outlines;
  useEffect(() => want(page), [page, want]);

  const found = outlines.of(page);
  const note = nothingToEditNote(found);
  const blocks = found?.blocks ?? [];
  const boxes = spaceOutlines(
    blocks.map((block) => context.toLocalBox(block.rect)),
    PAD_PX,
    GAP_PX
  );
  return (
    <>
      {blocks.map((block, index) =>
        isOpen(block, open) ? null : (
          <Outline
            key={index}
            box={boxes[index] ?? context.toLocalBox(block.rect)}
            block={block}
            onOpen={(at, clicked) => onOpen(page, at, clicked)}
          />
        )
      )}
      {note !== null && (
        <p
          data-edit-nothing
          className="absolute left-1/2 top-3 max-w-[80%] -translate-x-1/2 rounded-md border border-armory-border bg-armory-elevated px-2.5 py-1.5 text-center text-[11px] leading-snug text-text-secondary shadow-glow-sm"
        >
          {note}
        </p>
      )}
    </>
  );
}
