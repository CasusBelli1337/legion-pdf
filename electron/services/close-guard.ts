/**
 * The unsaved-work gate: everything that decides whether an attorney's edits
 * may leave this app, and every word the prompt says.
 *
 * The prompt is NATIVE (dialog.showMessageBox, main process) rather than
 * window.confirm — a renderer-side confirm blocks the renderer thread, freezes
 * the viewer behind the prompt, and wedges the app under automation. Only the
 * decision lives here, with no Electron import, so the one place in this app
 * that can lose a day's work is unit-tested branch by branch.
 *
 * Unsaved work is more than dirty bytes. Redaction marks, typed form answers
 * and live signatures live in the renderer, so a quit asks the renderer what it
 * holds and saves each of its documents through the renderer's own Save – the
 * same gates, in the same order, as File > Save (shared/exit-work.ts).
 */

import { countOf } from '@shared/plural';
import { marksFirst, settleInOrder } from '@shared/exit-work';
import type { RendererWork, UnsavedWork } from '@shared/exit-work';
import type { CloseChoice } from '@shared/types';

/** Structurally an Electron MessageBoxOptions, declared here to stay pure. */
export interface ConfirmPrompt {
  type: 'warning';
  title: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  noLink: true;
}

/** Button order, and therefore the meaning of the index the dialog answers. */
const CHOICES: readonly CloseChoice[] = ['save', 'discard', 'cancel'];

/** An index outside the buttons cancels: a stray answer never discards work. */
export function choiceOf(buttonIndex: number): CloseChoice {
  return CHOICES[buttonIndex] ?? 'cancel';
}

function promptFor(
  message: string,
  detail: string,
  [saveLabel, discardLabel]: readonly [string, string]
): ConfirmPrompt {
  return {
    type: 'warning',
    title: 'Unsaved changes',
    message,
    detail,
    buttons: [saveLabel, discardLabel, 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  };
}

type Leaving = 'close' | 'quit';

const SAVE_LABELS: Record<Leaving, readonly [string, string]> = {
  close: ['Save and close', 'Close without saving'],
  quit: ['Save and quit', 'Quit without saving'],
};

function marksPhrase(marks: number): string {
  return marks === 1 ? '1 redaction mark' : `${marks} redaction marks`;
}

/**
 * Marks and nothing else: "Save your changes?" would be the wrong question,
 * because there is nothing to save – the danger is text the attorney meant to
 * destroy leaving the building. "Apply redactions first" takes the save path,
 * whose redaction question offers Apply now, Save without redacting, or Cancel.
 */
function marksOnlyPrompt(fileName: string, marks: number, leaving: Leaving): ConfirmPrompt {
  const one = marks === 1;
  return promptFor(
    `${marksPhrase(marks)} on ${fileName} ${one ? 'has' : 'have'} not been applied.`,
    `Nothing has been redacted yet. If you ${leaving} without applying ` +
      `${one ? 'it, the mark is' : 'them, the marks are'} gone for good.`,
    ['Apply redactions first', `${leaving === 'close' ? 'Close' : 'Quit'} without applying`]
  );
}

/** Said beside other edits, so "Save" is not a surprise when a redaction question follows. */
function marksNote(marks: number): string {
  if (marks === 0) return '';
  const one = marks === 1;
  return (
    ` It also has ${marksPhrase(marks)} that ${one ? 'has' : 'have'} not been applied – you ` +
    `are asked about ${one ? 'it' : 'them'} before anything is saved.`
  );
}

function onePrompt(fileName: string, work: UnsavedWork, leaving: Leaving): ConfirmPrompt {
  if (!work.edits && work.pendingMarks > 0) {
    return marksOnlyPrompt(fileName, work.pendingMarks, leaving);
  }
  return promptFor(
    `Save your changes to ${fileName}?`,
    `If you ${leaving} without saving, the work you have done on this document is gone for good.` +
      marksNote(work.pendingMarks),
    SAVE_LABELS[leaving]
  );
}

/** What the attorney is asked when a tab with work in it is closed. */
export function closePrompt(
  fileName: string,
  work: UnsavedWork = { edits: true, pendingMarks: 0 }
): ConfirmPrompt {
  return onePrompt(fileName, work, 'close');
}

function listLine(document: UnsavedDocument): string {
  if (document.pendingMarks === 0) return document.fileName;
  return `${document.fileName} – ${marksPhrase(document.pendingMarks)} not applied yet`;
}

/** The same question at quit, summarised when more than one document is open. */
export function quitPrompt(documents: readonly UnsavedDocument[]): ConfirmPrompt {
  const [first] = documents;
  if (documents.length === 1 && first !== undefined)
    return onePrompt(first.fileName, first, 'quit');
  const anyMarks = documents.some((document) => document.pendingMarks > 0);
  return promptFor(
    `${countOf(documents.length, 'document')} have unsaved changes.`,
    `${documents.map(listLine).join('\n')}\n\nIf you quit without saving, the work you have ` +
      'done on these documents is gone for good.' +
      (anyMarks ? ' You are asked about the redaction marks before anything is saved.' : ''),
    ['Save all and quit', 'Quit without saving']
  );
}

/** One open document as main's byte store knows it. */
export interface OpenDocument {
  id: string;
  fileName: string;
  /** null = never written to disk, so saving it has to ask for a location. */
  filePath: string | null;
  dirty: boolean;
}

/** One open document with work that is not on disk yet. */
export interface UnsavedDocument extends UnsavedWork {
  id: string;
  fileName: string;
  filePath: string | null;
  /** The renderer has this tab open, so it is saved through the renderer's own Save. */
  inRenderer: boolean;
}

/**
 * Main's dirty bytes merged with what the renderer holds, the marked document
 * first. `renderer` null = the window could not answer, so only the byte store
 * is known – the best that can be done for a renderer that has crashed or hung.
 */
export function unsavedOf(
  open: readonly OpenDocument[],
  renderer: readonly RendererWork[] | null
): UnsavedDocument[] {
  const unsaved = open
    .map(({ id, fileName, filePath, dirty }): UnsavedDocument => {
      const held = renderer?.find((work) => work.docId === id);
      return {
        id,
        fileName,
        filePath,
        edits: dirty || (held?.edits ?? false),
        pendingMarks: held?.pendingMarks ?? 0,
        inRenderer: held !== undefined,
      };
    })
    .filter((document) => document.edits || document.pendingMarks > 0);
  return marksFirst(unsaved);
}

export interface QuitGuardDeps {
  openDocuments(): OpenDocument[];
  /** What the renderer holds that main cannot see. Null when the window cannot answer. */
  rendererWork(): Promise<RendererWork[] | null>;
  /** Raises the native prompt; resolves the index of the button pressed. */
  ask(prompt: ConfirmPrompt): Promise<number>;
  /**
   * The renderer's File > Save: every gate, then the write. False = it did not
   * land – including "Apply redactions now", which saves the redacted COPY and
   * leaves the source open and unwritten.
   */
  saveInRenderer(docId: string): Promise<boolean>;
  save(docId: string): Promise<void>;
  /** Save As. Resolves false when the attorney cancels the location dialog. */
  saveAs(docId: string): Promise<boolean>;
}

async function saveOne(deps: QuitGuardDeps, document: UnsavedDocument): Promise<boolean> {
  if (document.inRenderer) return deps.saveInRenderer(document.id);
  if (document.filePath === null) return deps.saveAs(document.id);
  await deps.save(document.id);
  return true;
}

/**
 * True = go ahead and quit. False = the attorney backed out and nothing was
 * lost. Cancelling any question on the way – a Save As dialog, a redaction or
 * signature question – cancels the quit, and the documents behind it are left
 * alone rather than half-saved. Applying redactions stops the quit too: the
 * redacted copy is saved and open, and the source stays open, as promised.
 */
export async function resolveQuit(deps: QuitGuardDeps): Promise<boolean> {
  const unsaved = unsavedOf(deps.openDocuments(), await deps.rendererWork());
  if (unsaved.length === 0) return true;

  const choice = choiceOf(await deps.ask(quitPrompt(unsaved)));
  if (choice !== 'save') return choice === 'discard';
  return settleInOrder(unsaved, (document) => saveOne(deps, document));
}
