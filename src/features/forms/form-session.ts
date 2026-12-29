/**
 * The bridge between one pdf.js document proxy and this lane's stores.
 *
 * Every edit op hands the viewer a NEW proxy with an EMPTY annotationStorage,
 * so typed answers would vanish on the first rotate or stamp. The session —
 * built once per proxy, cached on the proxy itself — re-seeds that storage
 * from the form store before any page renders its widgets, and folds storage
 * back into the store whenever the attorney types. The store is the truth;
 * pdf.js's storage is a per-proxy working copy.
 */

import { useEffect } from 'react';
import { getSessionBytes, useAppStore } from '@renderer/app/store';
import { isDocumentFor } from '@renderer/components/viewer/pdf-document-cache';
import type { PDFDocumentProxy } from '@renderer/lib/pdfjs';
import { fieldNameCount, foldStorage, storageSeeds, widgetsOf } from './field-map';
import type { FormWidget, RawFieldObject } from './field-map';
import { editsFor, useFormStore } from './form-store';
import { answersBeingWritten, answersJustWritten } from './save-filling';

export interface FormSession {
  widgets: readonly FormWidget[];
}

const sessions = new WeakMap<PDFDocumentProxy, Promise<FormSession>>();

export function isCurrentFormDocument(document: PDFDocumentProxy, docId: string): boolean {
  return isDocumentFor(document, getSessionBytes(docId));
}

/**
 * An answer whose field is gone (the pages it came in on were undone) has
 * nowhere to be written, and would stop every save. Said, never silent.
 */
function dropOrphans(docId: string, widgets: readonly FormWidget[]): void {
  const names = new Set(widgets.map((widget) => widget.name));
  const dropped = useFormStore.getState().dropMissing(docId, names);
  if (dropped === 0) return;
  const store = useAppStore.getState();
  const which = dropped === 1 ? 'The answer you typed was' : `${dropped} answers you typed were`;
  store.setNotice(`${which} dropped, because the form field is no longer in the document.`, docId);
}

async function buildSession(document: PDFDocumentProxy, docId: string): Promise<FormSession> {
  const fieldObjects = (await document.getFieldObjects()) as Record<
    string,
    RawFieldObject[]
  > | null;
  const widgets = fieldObjects === null ? [] : widgetsOf(fieldObjects);
  if (!isCurrentFormDocument(document, docId)) return { widgets };
  useFormStore.getState().setFieldCount(docId, fieldNameCount(widgets));
  dropOrphans(docId, widgets);
  seedAnswers({ widgets }, document, docId);
  return { widgets };
}

/**
 * The session for this proxy, building (and seeding) it on first ask. Both the
 * viewer state and every page's annotation layer await the same promise, so
 * seeding always finishes before the first widget is on screen.
 */
export function formSessionFor(document: PDFDocumentProxy, docId: string): Promise<FormSession> {
  let session = sessions.get(document);
  if (session === undefined) {
    session = buildSession(document, docId);
    sessions.set(document, session);
  }
  return session;
}

/**
 * Build (and seed) the session as soon as the viewer has a proxy, so the
 * field count is known before any widget page scrolls into view.
 */
export function useFormSession(document: PDFDocumentProxy | null, docId: string): void {
  useEffect(() => {
    if (document !== null) void formSessionFor(document, docId);
  }, [document, docId]);
}

/** Puts today's answers into a page about to be shown: some can be newer than its session. */
export function seedAnswers(
  session: FormSession,
  document: PDFDocumentProxy,
  docId: string
): ReturnType<typeof storageSeeds> {
  const seeds = storageSeeds(session.widgets, editsFor(docId));
  for (const [id, value] of seeds) document.annotationStorage.setValue(id, value);
  return seeds;
}

/**
 * Fold what pdf.js's inputs have written into annotationStorage back into the
 * form store. Wired to input/change events on each page's annotation layer.
 *
 * `typedIn` is the field the event came from. After a save the old page stays on
 * screen, and takes typing, until the new one is drawn: from it only that one
 * field counts, because everything else it holds is from before.
 */
export function syncStorageIntoStore(
  session: FormSession,
  document: PDFDocumentProxy,
  docId: string,
  typedIn?: string
): void {
  const read = (id: string) => {
    const raw = document.annotationStorage.getRawValue(id) as { value?: unknown } | undefined;
    return raw;
  };
  if (!isCurrentFormDocument(document, docId)) {
    const field = session.widgets.filter(({ id }) => id === typedIn);
    const typed = foldStorage(field, read, Object.fromEntries(field.map(({ name }) => [name, ''])));
    const saved = answersJustWritten(docId);
    // Leaving a field reports its value again. The one just saved is no new answer.
    const next = Object.entries({ ...editsFor(docId), ...typed }).filter(
      ([name, value]) => !(name in typed) || saved[name] !== value
    );
    useFormStore.getState().replaceEdits(docId, Object.fromEntries(next));
    return;
  }
  const edits = foldStorage(session.widgets, read, answersBeingWritten(docId));
  useFormStore.getState().replaceEdits(docId, edits);
}
