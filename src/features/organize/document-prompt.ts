/**
 * A question (or a longer answer) shown in a strip above the document instead
 * of a dialog over it. For choices that are not a point of no return – which
 * hidden information to remove – so the attorney can still read the page while
 * deciding, and for receipts too long for the footer.
 *
 * One prompt at a time, tied to the document it is about: it shows only while
 * that document is in front.
 */

import { create } from 'zustand';
import type { PdfRect } from '@shared/types';
import type { PagesRead } from '@renderer/features/page-moves/pages-now';

export interface PromptChoice {
  id: string;
  label: string;
  variant: 'primary' | 'quiet';
}

/** A line the attorney can tick before choosing. */
export interface CheckLine {
  id: string;
  label: string;
  /** Shown beside the label, quieter: a count, the pages. */
  aside?: string;
  /** A small explanation under the label. */
  note?: string;
  /** Ticked when the prompt opens. */
  on: boolean;
}

/** A place on a page the attorney can be taken to: "Show me" jumps there and outlines it. */
export interface PromptSpot {
  /** 1-based. */
  page: number;
  /** PDF user space of that page. */
  box: PdfRect;
}

/** One thing to look at, and every place it was found. */
export interface SpotGroup {
  line: string;
  spots: PromptSpot[];
  /** A choice about the whole group, unticked when the prompt opens; its id rides with the answer. */
  action?: { id: string; label: string };
  /** Each spot can be handed to the redaction tool as a pending mark. */
  redact?: boolean;
}

export interface DocumentPrompt {
  docId: string;
  message: string;
  /** The sentence that matters most: under the message, always in view, never in the scrolling list. */
  conclusion?: string;
  /** Supporting lines under the message, one per line. */
  details: string[];
  choices: PromptChoice[];
  /** Lines to tick; what is ticked rides with the answer. */
  checklist?: CheckLine[];
  /** Lines under the checklist, one per line. */
  footnotes?: string[];
  /** Passages to look at, each with a "Show me". */
  spots?: SpotGroup[];
  /**
   * `pagesNow` from BEFORE the look that found `spots` (`#seam:page-moves`). A long
   * document takes minutes to look through, and the pages can move meanwhile.
   */
  spotsReadOn?: PagesRead;
}

/** The choice pressed, and the checklist ids ticked when it was. */
export interface PromptAnswer {
  choice: string;
  ticked: string[];
}

interface PromptState {
  prompt: DocumentPrompt | null;
  ticked: string[];
  answer: ((answer: PromptAnswer) => void) | null;
  /** The spot "Show me" last went to: outlined on its page while the prompt is up. */
  shown: PromptSpot | null;
}

export const useDocumentPromptStore = create<PromptState>(() => ({
  prompt: null,
  ticked: [],
  answer: null,
  shown: null,
}));

export function showSpot(spot: PromptSpot): void {
  useDocumentPromptStore.setState({ shown: spot });
}

/** Settles whatever prompt is up with `choiceId` and takes it down. */
export function answerPrompt(choiceId: string): void {
  const { answer, ticked } = useDocumentPromptStore.getState();
  useDocumentPromptStore.setState({ prompt: null, ticked: [], answer: null, shown: null });
  answer?.({ choice: choiceId, ticked });
}

export function toggleLine(id: string): void {
  useDocumentPromptStore.setState(({ ticked }) => ({
    ticked: ticked.includes(id) ? ticked.filter((other) => other !== id) : [...ticked, id],
  }));
}

export const CANCELLED = 'cancel';

/**
 * Shows the prompt and resolves with the choice pressed and the lines ticked.
 * A newer prompt replaces an older one, which is answered "cancel" – never left
 * hanging.
 */
export function askWithChecklist(prompt: DocumentPrompt): Promise<PromptAnswer> {
  answerPrompt(CANCELLED);
  const ticked = (prompt.checklist ?? []).filter((line) => line.on).map((line) => line.id);
  return new Promise<PromptAnswer>((resolve) => {
    useDocumentPromptStore.setState({ prompt, ticked, answer: resolve, shown: null });
  });
}

/** Shows the prompt and resolves with the id of the choice pressed. */
export function askInStrip(prompt: DocumentPrompt): Promise<string> {
  return askWithChecklist(prompt).then((answer) => answer.choice);
}

/** A receipt with a Close button. Resolves when it is closed. */
export function showInStrip(
  docId: string,
  message: string,
  details: string[],
  {
    spots = [],
    conclusion,
    spotsReadOn,
  }: {
    spots?: SpotGroup[];
    conclusion?: string | undefined;
    spotsReadOn?: PagesRead | undefined;
  } = {}
): Promise<string> {
  return askInStrip({
    docId,
    message,
    details,
    choices: [{ id: CANCELLED, label: 'Close', variant: 'quiet' }],
    ...(spots.length > 0 ? { spots } : {}),
    ...(spotsReadOn === undefined ? {} : { spotsReadOn }),
    ...(conclusion === undefined ? {} : { conclusion }),
  });
}

/** A receipt: nothing to decide, only Close. */
export function isReceipt(prompt: DocumentPrompt): boolean {
  return (
    prompt.checklist === undefined && prompt.choices.every((choice) => choice.id === CANCELLED)
  );
}

/**
 * A receipt closes once another tool is chosen: it described the work that
 * produced it, not whatever comes next. A question stays until it is answered.
 */
export function receiptOutlived(
  prompt: DocumentPrompt,
  toolWhenShown: string | null,
  toolNow: string | null
): boolean {
  return isReceipt(prompt) && toolWhenShown !== toolNow;
}
