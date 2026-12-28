/**
 * Carrying out a layer survey, then taking the layer machinery itself out.
 *
 * After the content is rewritten, nothing may still let a viewer switch a
 * removed layer back on or read what it was called: every /OC key that names
 * it goes, every /Properties entry that is it goes, and every remaining
 * reference to it is cut, so the objects (and the layer names in them) become
 * unreachable and the save leaves them out.
 *
 * Layers whose content stays where it is – content that prints, or that
 * another reader shows, and that the attorney did not choose to remove – keep
 * working exactly as they did: their groups, the rules over them and the
 * file's layer list stay. When no layer is kept, /OCProperties goes too.
 */

import { PDFArray, PDFDict, PDFName, PDFRef, PDFStream } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject } from 'pdf-lib';
import { resourcesOf } from '../edit/page-resources';
import { editRemoving } from '../edit/rewrite-shows';
import { scanText } from '../edit/text-runs';
import { removeAnnotations } from './scrub-comments';
import { withoutImageData } from './scrub-layers-lex';
import { dictAt, entry, optionalKind, refsIn, resolve, ruleGroups } from './scrub-layers-state';
import type { StreamJob, Survey } from './scrub-layers-survey';
import { unlinkEverywhere } from './scrub-reachable';

/**
 * Hidden text that kept its place in a rewritten span becomes a `TJ` that moves
 * the pen exactly as far, so visible text after it on the line stays put. A
 * show the walker cannot measure keeps its fallback: the line move alone.
 */
async function fillShows(job: StreamJob): Promise<void> {
  if (job.plan.shows.length === 0) return;
  const content = withoutImageData(job.content, job.operations);
  const scan = scanText(content, await resourcesOf(job.resources));
  const byEnd = new Map(scan.shows.map((show) => [show.end, show]));
  for (const pending of job.plan.shows) {
    const show = byEnd.get(pending.operation.end);
    const edit = show === undefined ? null : editRemoving(show, () => true);
    if (edit !== null) pending.edit.text = ` ${edit.text} `;
  }
}

/** XObjects on a switched-off layer: out of every resource dictionary and every other reference. */
function dropHiddenXObjects(context: PDFContext, survey: Survey): void {
  const refs: PDFRef[] = [];
  for (const [xobjects, names] of survey.hiddenXObjects) {
    for (const name of names) {
      const held = xobjects.get(PDFName.of(name));
      if (held instanceof PDFRef) refs.push(held);
      xobjects.delete(PDFName.of(name));
    }
  }
  unlinkEverywhere(context, refs);
}

/**
 * An XObject painted only inside hidden spans – a picture that was on the
 * hidden layer and nowhere else – would otherwise stay in the file, attached to
 * the page but drawn by nothing. Dictionaries some unread stream also uses are
 * left alone: that stream may paint the name.
 */
function dropUnpainted(survey: Survey): void {
  for (const [xobjects, use] of survey.paint) {
    if (survey.unread.has(xobjects)) continue;
    for (const name of use.unpainted) {
      if (!use.painted.has(name)) xobjects.delete(PDFName.of(name));
    }
  }
}

/** Rewrites every planned stream and removes everything the survey found hidden. */
export async function commitSurvey(document: PDFDocument, survey: Survey): Promise<void> {
  for (const job of survey.jobs) {
    await fillShows(job);
    job.commit(job.plan.edits);
  }
  removeAnnotations(document, (annotation) => survey.hiddenAnnotations.has(annotation.dict));
  dropHiddenXObjects(document.context, survey);
  dropUnpainted(survey);
}

/** Every dictionary in the file, direct ones nested in others included. */
function eachDict(context: PDFContext, visit: (dict: PDFDict) => void): void {
  const pending: PDFObject[] = context.enumerateIndirectObjects().map(([, object]) => object);
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (next instanceof PDFStream) pending.push(next.dict);
    if (next instanceof PDFArray) for (const item of next.asArray()) pending.push(item);
    if (!(next instanceof PDFDict)) continue;
    visit(next);
    for (const value of next.values()) pending.push(value);
  }
}

/** The layers that must keep working: by reference, and by object for rules written inline. */
interface Kept {
  tags: Set<string>;
  objects: Set<PDFObject>;
}

/** A kept rule keeps every group it decides by, or it would decide differently. */
function keptLayers(context: PDFContext, values: readonly PDFObject[]): Kept {
  const kept: Kept = { tags: new Set(), objects: new Set() };
  const add = (value: PDFObject): void => {
    if (value instanceof PDFRef) kept.tags.add(value.tag);
    const target = resolve(context, value);
    if (target !== undefined) kept.objects.add(target);
  };
  for (const value of values) {
    add(value);
    const target = resolve(context, value);
    if (target instanceof PDFDict) ruleGroups(context, target).forEach(add);
  }
  return kept;
}

function isKept(context: PDFContext, kept: Kept, value: PDFObject | undefined): boolean {
  if (value instanceof PDFRef && kept.tags.has(value.tag)) return true;
  const target = resolve(context, value);
  return target !== undefined && kept.objects.has(target);
}

function dropLayerKeys(context: PDFContext, dict: PDFDict, kept: Kept): void {
  const goes = (value: PDFObject | undefined): boolean =>
    optionalKind(context, value) !== '' && !isKept(context, kept, value);
  if (goes(dict.get(PDFName.of('OC')))) dict.delete(PDFName.of('OC'));
  const properties = dictAt(dict, 'Properties');
  if (properties === undefined) return;
  for (const [key, value] of properties.entries()) {
    if (goes(value)) properties.delete(key);
  }
  if (properties.keys().length === 0) dict.delete(PDFName.of('Properties'));
}

function layerRefs(document: PDFDocument, kept: Kept): PDFRef[] {
  const { context } = document;
  const typed = context
    .enumerateIndirectObjects()
    .filter(([, object]) => optionalKind(context, object) !== '')
    .map(([ref]) => ref);
  const listed = refsIn(context, entry(dictAt(document.catalog, 'OCProperties'), 'OCGs'));
  return [...typed, ...listed].filter((ref) => !isKept(context, kept, ref));
}

/**
 * Takes out every trace of the layers that were removed or merged. `keep` is
 * what marks the content left on its layer (the survey's `kept`). Run after
 * `commitSurvey`.
 */
export function stripMachinery(document: PDFDocument, keep: readonly PDFObject[] = []): void {
  const { context } = document;
  const kept = keptLayers(context, keep);
  const refs = layerRefs(document, kept);
  eachDict(context, (dict) => dropLayerKeys(context, dict, kept));
  if (kept.objects.size === 0) document.catalog.delete(PDFName.of('OCProperties'));
  unlinkEverywhere(context, refs);
}
