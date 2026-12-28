/**
 * Only what the document still uses may leave this app.
 *
 * pdf-lib's writer serializes every object in its context, whether or not
 * anything points at it. And its parser reads a file front to back, so a file
 * that arrived with an edit history brings every object of every earlier
 * revision with it, minus only the ones a later revision overwrote by number.
 * A deleted comment, the content stream an edit replaced, an old Info
 * dictionary, a removed attachment: all of them would be written out again on
 * the next save, unreferenced but perfectly readable to `strings` or qpdf.
 *
 * So before anything is written, every indirect object that cannot be reached
 * from the trailer is deleted. "Reachable" is the PDF definition, nothing
 * cleverer: the catalog (/Root), the document information (/Info) and the
 * encryption dictionary (/Encrypt), and everything they lead to through any
 * dictionary, array or stream dictionary.
 */

import { PDFArray, PDFDict, PDFName, PDFRef, PDFStream } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFForm, PDFObject } from 'pdf-lib';
import { trimFormResources } from './form-resources';
import { trimPageResourcesInTurns } from './scrub-resources';

/** The trailer entries a reader starts from. /ID is direct and never a ref. */
function trailerRoots(context: PDFContext): PDFObject[] {
  const { Root, Info, Encrypt } = context.trailerInfo;
  return [Root, Info, Encrypt].filter((entry): entry is PDFObject => entry !== undefined);
}

function childrenOf(object: PDFObject): PDFObject[] {
  if (object instanceof PDFDict) return object.values();
  if (object instanceof PDFArray) return object.asArray();
  if (object instanceof PDFStream) return [object.dict];
  return [];
}

/** Tags ("12 0 R") of every indirect object reachable from the trailer. */
export function reachableTags(context: PDFContext): Set<string> {
  return reachableTagsFrom(context, trailerRoots(context));
}

/** Tags of every indirect object reachable from `roots`. */
export function reachableTagsFrom(context: PDFContext, roots: readonly PDFObject[]): Set<string> {
  const reached = new Set<string>();
  const pending: PDFObject[] = [...roots];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (next instanceof PDFRef) {
      if (reached.has(next.tag)) continue;
      reached.add(next.tag);
      const target = context.lookup(next);
      if (target !== undefined) pending.push(target);
      continue;
    }
    pending.push(...childrenOf(next));
  }
  return reached;
}

/** Every indirect object nothing reachable points at. */
export function unreachableRefs(context: PDFContext): PDFRef[] {
  const reached = reachableTags(context);
  return context
    .enumerateIndirectObjects()
    .map(([ref]) => ref)
    .filter((ref) => !reached.has(ref.tag));
}

/**
 * Deletes every unreachable object and returns how many went. Refuses to run
 * on a document with no catalog: "nothing is reachable" would delete it all.
 */
export function pruneUnreachable(document: PDFDocument): number {
  const { context } = document;
  if (context.trailerInfo.Root === undefined) {
    throw new Error(
      'The document is missing its main index, so what it uses cannot be worked out.'
    );
  }
  const orphans = unreachableRefs(context);
  for (const ref of orphans) context.delete(ref);
  return orphans.length;
}

/** What to do with one reference: keep it (undefined), cut it (null), or point it elsewhere. */
export type RefDecision = (ref: PDFRef) => PDFRef | null | undefined;

function rewriteDict(dict: PDFDict, decide: RefDecision): number {
  let changed = 0;
  for (const [key, value] of dict.entries()) {
    if (!(value instanceof PDFRef)) continue;
    const next = decide(value);
    if (next === undefined) continue;
    if (next === null) dict.delete(key);
    else dict.set(key, next);
    changed += 1;
  }
  return changed;
}

function rewriteArray(array: PDFArray, decide: RefDecision): number {
  let changed = 0;
  for (let index = array.size() - 1; index >= 0; index -= 1) {
    const value = array.get(index);
    if (!(value instanceof PDFRef)) continue;
    const next = decide(value);
    if (next === undefined) continue;
    if (next === null) array.remove(index);
    else array.set(index, next);
    changed += 1;
  }
  return changed;
}

function rewriteIn(object: PDFObject, decide: RefDecision): number {
  if (object instanceof PDFStream) return rewriteDict(object.dict, decide);
  if (object instanceof PDFDict) return rewriteDict(object, decide);
  if (object instanceof PDFArray) return rewriteArray(object, decide);
  return 0;
}

/**
 * Rewrites every reference held by anything reachable, as `decide` says. The
 * walk happens AFTER each object is rewritten, so a reference that was cut or
 * re-pointed is never followed into what it used to reach.
 */
export function rewriteRefsEverywhere(context: PDFContext, decide: RefDecision): number {
  let changed = 0;
  const visited = new Set<PDFObject>();
  const pending: PDFObject[] = trailerRoots(context);
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const object = next instanceof PDFRef ? context.lookup(next) : next;
    if (object === undefined || visited.has(object)) continue;
    visited.add(object);
    changed += rewriteIn(object, decide);
    pending.push(...childrenOf(object));
  }
  return changed;
}

/**
 * Removes every reference to `refs` from everything still reachable, so the
 * objects really become unreachable. Unhooking an annotation from its page is
 * not enough: a tagged file's structure tree points at it too (an /OBJR), a
 * reply points at its parent, and any one of those keeps it in the file.
 */
export function unlinkEverywhere(context: PDFContext, refs: readonly PDFRef[]): number {
  if (refs.length === 0) return 0;
  const doomed = new Set(refs.map((ref) => ref.tag));
  return rewriteRefsEverywhere(context, (ref) => (doomed.has(ref.tag) ? null : undefined));
}

interface FormCacheHolder {
  formCache?: { getValue(): PDFForm | undefined };
}

/**
 * Regenerates the appearance of every changed field that has a box to draw
 * in. A field with no box on any page (a bare value, often hidden data) has
 * nothing to draw, and pdf-lib's own form-wide update throws on it — which
 * used to make filling ANY field in such a form fail.
 */
function settleFieldAppearances(form: PDFForm): void {
  for (const field of form.getFields()) {
    if (!field.needsAppearancesUpdate()) continue;
    const boxed = field.acroField
      .getWidgets()
      .every((widget) => widget.dict.has(PDFName.of('Rect')));
    if (boxed) field.defaultUpdateAppearances(form.getDefaultFont());
  }
}

/**
 * Brings the document to the exact object set `save()` would write, then
 * prunes it. Field appearances are regenerated FIRST (pdf-lib would otherwise
 * do it inside save, after the prune, orphaning the old appearance streams that
 * still draw the previous value), and pending fonts and images are embedded so
 * their objects exist and are seen as reachable.
 */
export async function settleAndPrune(document: PDFDocument): Promise<number> {
  // pdf-lib keeps the form it handed out in a private cache; reading it through
  // getForm() would CREATE an AcroForm on a document that has none.
  const form = (document as unknown as FormCacheHolder).formCache?.getValue();
  if (form !== undefined) settleFieldAppearances(form);
  await document.flush();
  // Every page holds only the resources it draws with, so nothing a page does
  // not use (a removed page's picture behind a shared dictionary, a graphic
  // never drawn) is reachable when the prune runs. sealResult checks it.
  await trimPageResourcesInTurns(document);
  // The form-wide list too: a picture only a removed page's field drew (R4-C1).
  trimFormResources(document);
  // The writer replaces every stream's /Length with a direct number. Doing it
  // now means an indirect length object (LibreOffice writes them) is already
  // unreferenced when the prune runs, instead of orphaned by the write itself.
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    if (object instanceof PDFStream) object.updateDict();
  }
  return pruneUnreachable(document);
}
