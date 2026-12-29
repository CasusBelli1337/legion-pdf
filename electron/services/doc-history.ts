/**
 * Per-document edit history behind Undo/Redo.
 *
 * Every mutation in this app replaces a document's whole byte array (core/
 * functions are pure: bytes in, bytes out), so history is a stack of the
 * versions that came before, each labelled with the op that stepped away from
 * it. Nothing is copied — an entry holds the very buffer the store already
 * held, so the only cost is keeping it alive.
 *
 * Depth is capped because those buffers are whole PDFs. Ten steps back is deeper
 * than an attorney reaches after a mis-click. Ten copies of a 200 MB scan would
 * still be 2 GB, a quarter of an ordinary laptop, so the total is capped as well.
 */

import type { PageMap, UndoState } from '@shared/types';
import { bothTouched, type Touched } from './page-ledger';

/** Snapshots kept per document, oldest dropped first. */
export const UNDO_DEPTH = 10;

/**
 * Bytes of snapshots kept per document. All ten steps survive up to about 40 MB
 * a version. The latest step is kept whatever its size: there is always one way back.
 */
export const UNDO_BYTES = 400 * 1024 * 1024;

/** An empty snapshot would restore a 0-byte document — never a silent outcome. */
export class EmptySnapshotError extends Error {
  readonly code = 'EMPTY_SNAPSHOT';
  constructor(action: string) {
    super(`Refusing to ${action} an empty (0 byte) version of the document.`);
    this.name = 'EmptySnapshotError';
  }
}

/**
 * One version in the history. `tag` names the op that moved the document ACROSS
 * this boundary — the change an undo of this entry takes back, and the change a
 * redo of it puts back — so a lane can roll its own UI state to match the bytes
 * (`'exhibit:A'` tells the exhibit panel which label to restore). Undefined
 * when the change was made without a tag, which is every op that has not asked
 * for one.
 */
export interface HistoryEntry {
  /** The document as it stood at this point. Never empty. */
  bytes: Uint8Array;
  tag?: string;
  /**
   * Which change this boundary is, unique within this history. Like the tag it
   * names the change, so it rides across undo and redo unchanged – the
   * renderer's footer "Undo" link checks it before taking anything back.
   */
  mark: number;
  /**
   * Where the change across this boundary sent each page, when it renumbered
   * them (`#seam:page-moves`). It rides with the tag and mark, so undoing the
   * change can announce the same move run backwards.
   */
  pageMap?: PageMap;
  /** The pages whose content the change across this boundary rewrote (page-ledger.ts). */
  touched: Touched;
}

export class DocumentHistory {
  /** Versions before the current one, oldest first. */
  private readonly past: HistoryEntry[] = [];
  /** Versions undone away, ready to be stepped forward into. */
  private readonly future: HistoryEntry[] = [];
  /** Never reused, so a mark the renderer holds cannot come to name a later change. */
  private nextMark = 1;
  /** The latest step let go for its size (UndoState.lostMark). */
  private lostMark: number | undefined;

  constructor(
    private readonly depth: number = UNDO_DEPTH,
    private readonly maxBytes: number = UNDO_BYTES
  ) {}

  /**
   * Records the bytes a mutation is about to replace, under the tag of the
   * mutation making the replacement. A new edit invalidates the redo stack:
   * those versions can no longer be reached from here.
   */
  record(priorBytes: Uint8Array, tag?: string, pageMap?: PageMap, touched: Touched = 'all'): void {
    if (priorBytes.byteLength === 0) throw new EmptySnapshotError('record');
    // Undone all the way down, so what was lost lies behind a point nobody can go back past.
    if (this.past.length === 0) this.lostMark = undefined;
    this.past.push({
      bytes: priorBytes,
      tag,
      mark: this.nextMark++,
      touched,
      ...(pageMap === undefined ? {} : { pageMap }),
    });
    if (this.past.length > this.depth) this.past.shift();
    this.future.length = 0;
    this.dropOverBudget();
  }

  /** A change that finishes the latest step: undoing it takes back what both did. */
  join(touched: Touched): void {
    const top = this.past.at(-1);
    if (top !== undefined) top.touched = bothTouched(top.touched, touched);
  }

  /** Lets the oldest versions go until the rest fit, but never the latest one. */
  private dropOverBudget(): void {
    let held = this.past.reduce((sum, entry) => sum + entry.bytes.byteLength, 0);
    while (held > this.maxBytes && this.past.length > 1) {
      const dropped = this.past.shift();
      held -= dropped?.bytes.byteLength ?? 0;
      this.lostMark = dropped?.mark;
    }
  }

  /**
   * The entry an undo would land on, without moving the history. The caller
   * checks that version before committing, so a restore that fails validation
   * leaves the stacks exactly where they were.
   */
  peekBack(): HistoryEntry | null {
    return this.past.at(-1) ?? null;
  }

  /** The entry a redo would land on, without moving the history. */
  peekForward(): HistoryEntry | null {
    return this.future.at(-1) ?? null;
  }

  /** The version before `currentBytes`, or null when there is nothing to undo. */
  stepBack(currentBytes: Uint8Array): HistoryEntry | null {
    return this.step(this.past, this.future, currentBytes);
  }

  /** The version undone away most recently, or null when there is nothing to redo. */
  stepForward(currentBytes: Uint8Array): HistoryEntry | null {
    return this.step(this.future, this.past, currentBytes);
  }

  /** Every version kept, in no particular order. */
  versions(): Uint8Array[] {
    return [...this.past, ...this.future].map((entry) => entry.bytes);
  }

  /** Drops every snapshot — used when the document leaves the store. */
  clear(): void {
    this.lostMark = undefined;
    this.past.length = 0;
    this.future.length = 0;
  }

  get state(): UndoState {
    const top = this.past.at(-1);
    return {
      canUndo: top !== undefined,
      canRedo: this.future.length > 0,
      ...(top === undefined ? {} : { undoMark: top.mark }),
      ...(this.lostMark === undefined ? {} : { lostMark: this.lostMark }),
    };
  }

  /**
   * Both directions are the same move: pop the version being stepped to, and
   * push what was current onto the opposite stack. Neither stack can outgrow
   * the depth, because a step only ever moves one entry across.
   *
   * The tag and mark ride across with it. They label the boundary between the
   * two versions, not either one of them, so undoing and redoing the same
   * change always reports the same tag and mark.
   */
  private step(
    from: HistoryEntry[],
    to: HistoryEntry[],
    currentBytes: Uint8Array
  ): HistoryEntry | null {
    const restored = from.pop();
    if (restored === undefined) return null;
    if (restored.bytes.byteLength === 0) throw new EmptySnapshotError('restore');
    if (currentBytes.byteLength === 0) throw new EmptySnapshotError('step away from');
    to.push({
      bytes: currentBytes,
      tag: restored.tag,
      mark: restored.mark,
      touched: restored.touched,
      ...(restored.pageMap === undefined ? {} : { pageMap: restored.pageMap }),
    });
    return restored;
  }
}
