/**
 * The words for every way a marked document could leave the app other than
 * Save (print, export, send for signature, copy pages out, split). Each names
 * the real consequence – the text under a mark is still in the file until the
 * marks are applied – and where to go next if the attorney applies first.
 */

import { countOf } from '@shared/plural';

/** Ways out that the exit gate guards. Save, Save As and close have their own gate. */
export type ExitKind = 'print' | 'export' | 'esign' | 'extract' | 'split';

interface ExitCopy {
  consequence: string;
  leaveLabel: string;
  /** The footer notice once the redacted copy is open in its own tab. */
  afterApply: string;
}

const OPEN_IN_TAB = 'The redacted copy is open in its own tab.';

const EXIT_COPY: Record<ExitKind, ExitCopy> = {
  print: {
    consequence: 'Printing now prints the text under the marks.',
    leaveLabel: 'Print without redacting',
    afterApply: `${OPEN_IN_TAB} Print it from there.`,
  },
  export: {
    consequence: 'Exporting now writes the text under the marks into the exported file.',
    leaveLabel: 'Export without redacting',
    afterApply: `${OPEN_IN_TAB} Export it from there.`,
  },
  esign: {
    consequence: 'Sending now sends the text under the marks to everyone who signs.',
    leaveLabel: 'Send without redacting',
    afterApply: `${OPEN_IN_TAB} Send it for signature from there.`,
  },
  extract: {
    consequence:
      'Copying or moving these pages now carries the text under the marks into the new file.',
    leaveLabel: 'Continue without redacting',
    afterApply: `${OPEN_IN_TAB} Copy the pages from there.`,
  },
  split: {
    consequence: 'Splitting now carries the text under the marks into every part.',
    leaveLabel: 'Split without redacting',
    afterApply: `${OPEN_IN_TAB} Split it from there.`,
  },
};

export function exitCopy(exit: ExitKind): ExitCopy {
  return EXIT_COPY[exit];
}

/** "3 marks are not redacted yet." – the banner says it, so do the gates. */
export function pendingMarksWaiting(count: number): string {
  return `${countOf(count, 'mark')} ${count === 1 ? 'is' : 'are'} not redacted yet.`;
}

export const STILL_IN_FILE = 'The text is still in the file.';

export const APPLY_FIRST_LABEL = 'Apply redactions first';

export function applyFirstExplanation(count: number, pages: number): string {
  const marks = countOf(count, 'mark');
  const on = countOf(pages, 'page');
  return (
    `Apply redactions first: the ${marks} on ${on} ${count === 1 ? 'is' : 'are'} blacked out and destroyed, and the ` +
    'redacted copy opens in its own tab. This cannot be undone – not even with Undo. Your ' +
    'original stays open, unredacted.'
  );
}

export const EXIT_CANCEL_NOTE = 'Cancel goes back to the document and does nothing.';

/**
 * Ways out that end the marks themselves. They live in the window's memory only
 * (a list of what to redact is never written to disk), so a restart for an
 * update, closing the program and closing the tab all lose them. Print and the
 * rest leave the document open, and its marks with it.
 */
export type Departure = 'restart' | 'quit' | 'close';

interface DepartureCopy {
  consequence: string;
  leaveLabel: string;
  leaveNote: string;
}

function departureText(doing: string, verb: string): string {
  return (
    `Your redaction marks are not saved with the file. ${doing} removes them, and nothing will ` +
    `have been redacted. Apply them first, or ${verb} and mark again later.`
  );
}

const SAVED_UNREDACTED = 'the document is saved exactly as it looks now, unredacted';

const DEPARTURE_COPY: Record<Departure, DepartureCopy> = {
  restart: {
    consequence: departureText('Restarting', 'restart'),
    leaveLabel: 'Restart without them',
    leaveNote: `Restart without them: ${SAVED_UNREDACTED}, and the marks are gone after the restart.`,
  },
  quit: {
    consequence: departureText('Closing Legion PDF', 'close it'),
    leaveLabel: 'Close without them',
    leaveNote: `Close without them: ${SAVED_UNREDACTED}, and the marks are gone when Legion PDF closes.`,
  },
  close: {
    consequence: departureText('Closing this document', 'close it'),
    leaveLabel: 'Close without them',
    leaveNote: `Close without them: ${SAVED_UNREDACTED}, and the marks are gone when it closes.`,
  },
};

export function departureCopy(leaving: Departure): DepartureCopy {
  return DEPARTURE_COPY[leaving];
}

export const APPLY_BEFORE_LEAVING_LABEL = 'Apply first';

/** Applying stops the exit: the source stays open, and the attorney leaves when ready. */
export function applyBeforeLeavingExplanation(count: number, pages: number): string {
  return (
    `Apply first: the ${countOf(count, 'mark')} on ${countOf(pages, 'page')} ${count === 1 ? 'is' : 'are'} blacked ` +
    'out and destroyed, and you are asked where to save the redacted copy. This cannot be undone ' +
    '– not even with Undo. Legion PDF stays open, with your original unredacted.'
  );
}

/** A redaction that failed on the way out: nothing left, nothing was destroyed. */
export const REDACTION_NOT_APPLIED_AT_EXIT =
  'The redaction could not be applied, so nothing left the app. Your document was not changed.';
