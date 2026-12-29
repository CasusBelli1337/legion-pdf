/**
 * The state behind "Edit text": which paragraph is open, what has been typed
 * into it, and what the engine says the edit will do. A dry run follows the
 * typing (debounced) so the note under the box says "this will be set in
 * Times" BEFORE the attorney commits, never after.
 *
 * Committing goes through the shared document-op runner, so the page re-reads
 * the new bytes, the footer gets the receipt, and Undo covers the edit like
 * any other change.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DocumentSession, PdfPoint, TextEditBlock, WordCopy } from '@shared/types';
import { spanOverlaps } from '@shared/unseen-text';
import { rememberCopies } from '@renderer/features/copies';
import type { StampRunner } from '@renderer/features/stamps/use-stamp-runner';
import { marksOf, useRedactionStore } from '@renderer/features/redact/redaction-store';
import { describeError } from '@renderer/lib/describe-error';
import { NOTHING_TO_EDIT, editReceipt, openingNote, planNote, type EditNote } from './edit-notes';

/** How long after the last keystroke the plan is refreshed. */
const DRY_RUN_DELAY_MS = 300;

const UNDER_A_MARK =
  'This paragraph has a redaction mark on it. Apply or remove the mark, then edit the text.';

export type BlockPhase = 'idle' | 'opening' | 'typing' | 'saving';

export interface BlockEditing {
  block: TextEditBlock | null;
  phase: BlockPhase;
  text: string;
  note: EditNote | null;
  /** Where on the page the attorney clicked to open the paragraph, for the cursor. */
  clicked: PdfPoint | null;
  /**
   * Opens the paragraph at `at`. `clicked` is where the mouse actually was when
   * that differs — an outline opens its paragraph by the engine's anchor, but
   * the cursor still belongs under the click.
   */
  open(page: number, at: PdfPoint, clicked?: PdfPoint): Promise<void>;
  setText(text: string): void;
  /** Resolves true when nothing typed is left outside the document. */
  commit(): Promise<boolean>;
  cancel(): void;
}

interface Open {
  block: TextEditBlock;
  text: string;
  clicked: PdfPoint;
}

function useDryRun(docId: string, open: Open | null, setNote: (note: EditNote) => void): void {
  useEffect(() => {
    if (open === null || open.text === open.block.text) return;
    const { block, text } = open;
    const timer = setTimeout(() => {
      void window.librarius.edit
        .replaceText(docId, { page: block.page, block, text, dryRun: true })
        .then((result) => setNote(planNote(block, result.detail)))
        .catch((error: unknown) => setNote({ kind: 'error', text: describeError(error) }));
    }, DRY_RUN_DELAY_MS);
    return () => clearTimeout(timer);
  }, [docId, open, setNote]);
}

type Opened = { block: TextEditBlock; note: EditNote } | { block: null; note: EditNote };

/** The box would put the whole paragraph on screen again, though only one word of it is marked. */
function touchesMark(docId: string, { page, rect, text }: TextEditBlock): boolean {
  const { x, y, width, height } = rect;
  const span = { x, y, width, size: height, characters: text.length };
  const marks = marksOf(useRedactionStore.getState(), docId).filter((mark) => mark.page === page);
  return spanOverlaps(
    span,
    marks.map((mark) => mark.rect)
  );
}

/** Asks the engine what paragraph sits under the click. Never throws. */
export async function inspectAt(docId: string, page: number, at: PdfPoint): Promise<Opened> {
  try {
    const block = await window.librarius.edit.inspect(docId, { page, at });
    if (block === null) return { block: null, note: { kind: 'warn', text: NOTHING_TO_EDIT } };
    if (touchesMark(docId, block))
      return { block: null, note: { kind: 'warn', text: UNDER_A_MARK } };
    return { block, note: openingNote(block) };
  } catch (error) {
    return { block: null, note: { kind: 'error', text: describeError(error) } };
  }
}

/** Writes the edit through the runner; resolves true when it landed. */
async function commitThrough(runner: StampRunner, docId: string, open: Open): Promise<boolean> {
  let left: WordCopy[] | undefined;
  let landed = false;
  await runner.run('Replacing the text', async () => {
    const { block, text } = open;
    const result = await window.librarius.edit.replaceText(docId, {
      page: block.page,
      block,
      text,
    });
    landed = true;
    left = result.detail.copies?.left;
    return editReceipt(block, result.detail);
  });
  // A bookmark or tooltip still holding the old words is offered above the footer.
  if (landed) await rememberCopies(docId, 'edit', left);
  return landed;
}

interface CommitDeps {
  open: Open | null;
  docId: string;
  runner: StampRunner;
  cancel(): void;
  setPhase(phase: BlockPhase): void;
}

/**
 * Writes the open paragraph into the document; resolves true when nothing typed
 * is left outside it. Clicking Save takes the cursor out of the box (one
 * commit) and then runs the save's own (a second): whoever asks while a write
 * is in the air is handed that write, not a refusal.
 */
function useCommit({ open, docId, runner, cancel, setPhase }: CommitDeps): () => Promise<boolean> {
  const writing = useRef<Promise<boolean> | null>(null);
  return useCallback((): Promise<boolean> => {
    if (writing.current !== null) return writing.current;
    if (open === null) return Promise.resolve(true);
    if (open.text === open.block.text) {
      cancel();
      return Promise.resolve(true);
    }
    setPhase('saving');
    const attempt = commitThrough(runner, docId, open).then((landed) => {
      writing.current = null;
      if (landed) cancel();
      else setPhase('typing');
      return landed;
    });
    writing.current = attempt;
    return attempt;
  }, [cancel, docId, open, runner, setPhase]);
}

export function useBlockEditing(session: DocumentSession, runner: StampRunner): BlockEditing {
  const [open, setOpen] = useState<Open | null>(null);
  const [phase, setPhase] = useState<BlockPhase>('idle');
  const [note, setNote] = useState<EditNote | null>(null);
  const docId = session.id;

  useDryRun(docId, open, setNote);

  const cancel = useCallback((): void => {
    setOpen(null);
    setPhase('idle');
    setNote(null);
  }, []);

  const openAt = useCallback(
    async (page: number, at: PdfPoint, clicked: PdfPoint = at): Promise<void> => {
      setPhase('opening');
      const opened = await inspectAt(docId, page, at);
      setNote(opened.note);
      const { block } = opened;
      setOpen(block === null ? null : { block, text: block.text, clicked });
      setPhase(opened.block === null ? 'idle' : 'typing');
    },
    [docId]
  );

  const commit = useCommit({ open, docId, runner, cancel, setPhase });

  return {
    block: open?.block ?? null,
    phase,
    text: open?.text ?? '',
    note,
    clicked: open?.clicked ?? null,
    open: openAt,
    setText: (text) => setOpen((current) => (current === null ? null : { ...current, text })),
    commit,
    cancel,
  };
}
