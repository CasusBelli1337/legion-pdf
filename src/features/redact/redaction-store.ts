/**
 * The marked state, held outside the panel component on purpose.
 *
 * A dock panel unmounts the moment the attorney switches tools, and marks that
 * vanish because someone looked at the Bates panel would be worse than no marks
 * at all. So marking lives here, keyed to the document it belongs to: switching
 * DOCUMENTS clears it — carrying marks onto a different file is how the wrong
 * page gets destroyed — and switching tools does not.
 *
 * Marked state is reversible; only apply is not.
 */

import { create } from 'zustand';
import type {
  PageNews,
  PdfRect,
  ProgressEvent,
  RedactVerifyResult,
  RedactionBox,
  TextMatch,
} from '@shared/types';
import { marksFromMatches } from './mark-geometry';
import { isStillNow, type PagesRead } from '@renderer/features/page-moves/pages-now';
import { followMarks } from './page-follow';

export type RedactPhase = 'idle' | 'running' | 'done' | 'failed';

/**
 * One run, kept beside the marks rather than inside the panel. The receipt
 * outlives the tab switch: applying opens the redacted document in a new tab
 * and makes it active, and a receipt that disappeared at that exact moment
 * would be a proof the attorney never got to read.
 */
export interface RedactionRun {
  phase: RedactPhase;
  /** The document the marks came from. Progress events are matched to it. */
  sourceDocId: string | null;
  /** The redacted document, once main has adopted it. */
  resultDocId: string | null;
  progress: ProgressEvent | null;
  receipt: RedactVerifyResult | null;
  error: string | null;
}

const IDLE_RUN: RedactionRun = {
  phase: 'idle',
  sourceDocId: null,
  resultDocId: null,
  progress: null,
  receipt: null,
  error: null,
};

export interface RedactionState {
  /** The document these marks belong to. Anything else is a different file. */
  docId: string | null;
  marks: RedactionBox[];
  selectedId: string | null;
  /** True while the draw tool is armed and the page accepts a new box. */
  drawing: boolean;
  /** Keep the rebuilt pages searchable by re-reading the burned raster. */
  reOcr: boolean;
  run: RedactionRun;
  /**
   * Marks on documents that are open but not in front. Marking is shown for one
   * document at a time, but a tab switch must never lose another document's
   * marks: they used to be cleared, and the file could then be saved unredacted
   * with no question asked (live QA, 2026-12-27).
   */
  shelf: Record<string, RedactionBox[]>;

  forDocument(docId: string | null): void;
  /**
   * The document's pages were renumbered: every mark follows its page or is
   * dropped. Returns the sentence to show when marks went, else null.
   */
  followPages(docId: string, move: PageNews): string | null;
  /** Drops the marks of documents that are no longer open. */
  retainDocuments(docIds: readonly string[]): void;
  startRun(sourceDocId: string): void;
  noteProgress(progress: ProgressEvent): void;
  noteResultDocument(resultDocId: string): void;
  finishRun(receipt: RedactVerifyResult, sourceDocId?: string): void;
  failRun(error: string): void;
  resetRun(): void;
  /**
   * A box drawn on a page of the document in front. `read` says which version was
   * on screen (`pages-now.ts`); a box read off any other than today's is not
   * made, and the answer is false. The same for the two below.
   */
  addMark(page: number, rect: PdfRect, read: PagesRead): boolean;
  updateMark(id: string, rect: PdfRect, read: PagesRead): boolean;
  removeMark(id: string): void;
  clearMarks(): void;
  selectMark(id: string | null): void;
  markMatches(matches: readonly TextMatch[], read: PagesRead): boolean;
  setDrawing(drawing: boolean): void;
  setReOcr(reOcr: boolean): void;
}

/**
 * On by default (F-7). Off, a redacted production comes back as a pure 300 DPI
 * picture that extracts to nothing, and an attorney only finds out downstream.
 * The destruction is identical either way — the re-OCR path is verified after
 * the new text layer is written — so the searchable output is the safe default.
 */
export const SEARCHABLE_BY_DEFAULT = true;

let counter = 0;

function nextId(): string {
  counter += 1;
  return `mark-${counter}`;
}

/** Distinct 1-based pages carrying at least one mark, ascending. */
export function pagesOf(marks: readonly RedactionBox[]): number[] {
  return [...new Set(marks.map((mark) => mark.page))].sort((left, right) => left - right);
}

/**
 * The text of every search hit that was marked — exactly what the verification
 * pass is asked to prove absent. Hand-drawn boxes contribute nothing here, and
 * are proved by the page-level check instead.
 */
export function verifyStringsOf(marks: readonly RedactionBox[]): string[] {
  const seen = new Map<string, string>();
  for (const mark of marks) {
    const text = mark.sourceMatch?.text.trim() ?? '';
    if (text.length > 0 && !seen.has(text.toLowerCase())) seen.set(text.toLowerCase(), text);
  }
  return [...seen.values()];
}

/** Marks already covering the same page and rectangle, so re-marking is a no-op. */
function withoutDuplicates(
  existing: readonly RedactionBox[],
  added: readonly RedactionBox[]
): RedactionBox[] {
  const key = (mark: RedactionBox): string =>
    `${mark.page}:${mark.rect.x.toFixed(2)}:${mark.rect.y.toFixed(2)}:` +
    `${mark.rect.width.toFixed(2)}:${mark.rect.height.toFixed(2)}`;
  const known = new Set(existing.map(key));
  return added.filter((mark) => !known.has(key(mark)));
}

/** True for page numbers read from today's version of the document in front. */
function isFor(docId: string | null, read: PagesRead): boolean {
  return read.docId === docId && isStillNow(read);
}

/** Written into the mark as it is made, from where it was read and not from what is so now. */
function madeOn(page: number, { revision }: PagesRead): Pick<RedactionBox, 'made'> {
  return revision === undefined ? {} : { made: { revision, page } };
}

/** The receipt survives a move to the document the run produced, or back. */
function runFor(run: RedactionRun, docId: string | null): RedactionRun {
  const belongs = run.resultDocId === docId || run.sourceDocId === docId;
  return belongs ? run : IDLE_RUN;
}

type Setter = (
  updater: Partial<RedactionState> | ((state: RedactionState) => Partial<RedactionState>)
) => void;

type RunActions = Pick<
  RedactionState,
  'startRun' | 'noteProgress' | 'noteResultDocument' | 'finishRun' | 'failRun' | 'resetRun'
>;

function runActions(set: Setter): RunActions {
  return {
    startRun: (sourceDocId) => set({ run: { ...IDLE_RUN, phase: 'running', sourceDocId } }),

    noteProgress: (progress) =>
      set((state) => (state.run.phase === 'running' ? { run: { ...state.run, progress } } : state)),

    noteResultDocument: (resultDocId) => set((state) => ({ run: { ...state.run, resultDocId } })),

    /**
     * A finished run clears the marks it applied: they have been destroyed, not
     * lost. `sourceDocId` names the document they were on, because the attorney
     * may have gone to another tab while the run was working, and the run's own
     * record is reset by that switch.
     */
    finishRun: (receipt, sourceDocId) =>
      set((state) => {
        const source = sourceDocId ?? state.run.sourceDocId ?? state.docId;
        const inFront = source === state.docId;
        const reported = state.run.phase === 'running';
        return {
          run: reported
            ? { ...state.run, phase: 'done', progress: null, receipt, error: null }
            : state.run,
          marks: inFront ? [] : state.marks,
          shelf: withoutShelved(state, source),
          selectedId: inFront ? null : state.selectedId,
          drawing: inFront ? false : state.drawing,
        };
      }),

    failRun: (error) =>
      set((state) => ({ run: { ...state.run, phase: 'failed', progress: null, error } })),

    resetRun: () => set({ run: IDLE_RUN }),
  };
}

/** The marks of any open document: the one in front, or one on the shelf. */
export function marksOf(state: RedactionState, docId: string): readonly RedactionBox[] {
  return state.docId === docId ? state.marks : (state.shelf[docId] ?? []);
}

/** Puts the front document's marks on the shelf and brings another document's back. */
function switchedTo(state: RedactionState, docId: string | null): Partial<RedactionState> {
  if (state.docId === docId) return state;
  const shelf = { ...state.shelf };
  if (state.docId !== null && state.marks.length > 0) shelf[state.docId] = state.marks;
  const marks = docId === null ? [] : (shelf[docId] ?? []);
  if (docId !== null) delete shelf[docId];
  return {
    docId,
    marks,
    shelf,
    selectedId: null,
    drawing: false,
    reOcr: state.reOcr,
    run: runFor(state.run, docId),
  };
}

/** One document's marks carried across a page move, wherever they are being held. */
function movedMarks(
  state: RedactionState,
  docId: string,
  move: PageNews
): { state: Partial<RedactionState>; note: string | null } {
  const { marks, note } = followMarks(marksOf(state, docId), move);
  if (state.docId === docId) {
    const selected = marks.some((mark) => mark.id === state.selectedId);
    return { state: { marks, selectedId: selected ? state.selectedId : null }, note };
  }
  if (state.shelf[docId] === undefined) return { state: {}, note };
  const shelf = {
    ...withoutShelved(state, docId),
    ...(marks.length > 0 ? { [docId]: marks } : {}),
  };
  return { state: { shelf }, note };
}

function withoutShelved(state: RedactionState, docId: string | null): RedactionState['shelf'] {
  if (docId === null || state.shelf[docId] === undefined) return state.shelf;
  const { [docId]: _applied, ...rest } = state.shelf;
  return rest;
}

type MarkActions = Pick<
  RedactionState,
  'addMark' | 'updateMark' | 'removeMark' | 'clearMarks' | 'selectMark' | 'markMatches'
>;

function markActions(set: Setter, get: () => RedactionState): MarkActions {
  return {
    addMark: (page, rect, read) => {
      if (!isFor(get().docId, read)) return false;
      set((state) => {
        const mark: RedactionBox = { id: nextId(), page, rect, ...madeOn(page, read) };
        return { marks: [...state.marks, mark], selectedId: mark.id };
      });
      return true;
    },

    updateMark: (id, rect, read) => {
      if (!isFor(get().docId, read)) return false;
      set((state) => ({
        marks: state.marks.map((mark) =>
          mark.id === id ? { ...mark, rect, ...madeOn(mark.page, read) } : mark
        ),
      }));
      return true;
    },

    removeMark: (id) =>
      set((state) => ({
        marks: state.marks.filter((mark) => mark.id !== id),
        selectedId: state.selectedId === id ? null : state.selectedId,
      })),

    clearMarks: () => set({ marks: [], selectedId: null }),

    selectMark: (selectedId) => set({ selectedId }),

    markMatches: (matches, read) => {
      if (!isFor(get().docId, read)) return false;
      const added = marksFromMatches(matches).map((mark) => ({
        ...mark,
        ...madeOn(mark.page, read),
      }));
      set((state) => ({
        marks: [...state.marks, ...withoutDuplicates(state.marks, added)],
        selectedId: null,
      }));
      return true;
    },
  };
}

export const useRedactionStore = create<RedactionState>((set, get) => ({
  docId: null,
  marks: [],
  selectedId: null,
  drawing: false,
  reOcr: SEARCHABLE_BY_DEFAULT,
  run: IDLE_RUN,
  shelf: {},
  ...runActions(set),
  ...markActions(set, get),

  forDocument: (docId) => set((state) => switchedTo(state, docId)),

  followPages: (docId, move) => {
    const moved = movedMarks(get(), docId, move);
    set(moved.state);
    return moved.note;
  },

  retainDocuments: (docIds) =>
    set((state) => {
      const kept = Object.entries(state.shelf).filter(([docId]) => docIds.includes(docId));
      return kept.length === Object.keys(state.shelf).length
        ? state
        : { shelf: Object.fromEntries(kept) };
    }),

  setDrawing: (drawing) => set({ drawing }),
  setReOcr: (reOcr) => set({ reOcr }),
}));

/**
 * Marks drawn on this document and not applied yet — what the save gate and the
 * close guard ask about, from outside React. Marking is scoped to ONE document
 * at a time, so any other id is zero rather than another file's marks.
 */
export function pendingMarkCount(docId: string): number {
  return marksOf(useRedactionStore.getState(), docId).length;
}

/** True when saving or closing this document would leave marks unapplied. */
export function hasPendingMarks(docId: string): boolean {
  return pendingMarkCount(docId) > 0;
}
