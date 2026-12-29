/**
 * A page's layers go where the page goes.
 *
 * A copied page keeps its layer marks, but which layers are switched OFF is in
 * the document's layer list (/OCProperties), which pdf-lib's page copier leaves
 * behind. Without the list every layer shows: Extract, Split, Delete, Combine
 * and Insert each made a file in which a layer the attorney had switched off was
 * on the page for anyone to read, on screen and in print. (A redacted copy had
 * the same fault once, see core/redact/carry-layers.ts.)
 *
 * The list is copied by the SAME copier as the pages, so it names the very
 * groups their marks point at, and joined to the list of the file they go into.
 * Only layers the copied pages still use stay on it: the name of a layer that is
 * only on a page left out can say as much as the page.
 */

import { PDFArray, PDFDict, PDFName, PDFRef } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject, PDFObjectCopier } from 'pdf-lib';
import { dictAt, entry, refsIn } from './scrub-layers-dict';
import { reachableTagsFrom } from './scrub-reachable';

const LAYERS = PDFName.of('OCProperties');
const GROUPS = PDFName.of('OCGs');
const CONFIG = PDFName.of('D');
const OFF = PDFName.of('OFF');
/** Lists that only ever grow when two files are joined. The automatic states keep print-only layers off screen. */
const LISTS = ['Locked', 'RBGroups', 'Order', 'AS'].map((name) => PDFName.of(name));

/** Groups each target took from its sources; what else it lists is its own business. */
const brought = new WeakMap<PDFDocument, Set<string>>();

/**
 * The groups that start switched off, said outright. A file may say "everything is off
 * but these" instead, which would mean something else once joined to another list.
 */
function switchedOff(context: PDFContext, groups: readonly PDFRef[], config: PDFDict): PDFRef[] {
  const off = new Set(refsIn(context, config.get(OFF)));
  if (entry(config, 'BaseState') !== PDFName.of('OFF')) return [...off];
  const on = new Set(refsIn(context, config.get(PDFName.of('ON'))));
  return groups.filter((group) => off.has(group) || !on.has(group));
}

/** The document's layer list in one plain form, or undefined when no reader would act on it. */
function layerList(document: PDFDocument): PDFDict | undefined {
  const { context } = document;
  const properties = dictAt(document.catalog, 'OCProperties');
  const config = dictAt(properties, 'D');
  if (config === undefined || !(entry(properties, 'OCGs') instanceof PDFArray)) return undefined;
  const groups = refsIn(context, properties?.get(GROUPS));
  const plain = context.obj({ OFF: switchedOff(context, groups, config) });
  for (const key of LISTS) {
    const list = context.lookup(config.get(key));
    if (list instanceof PDFArray) plain.set(key, list);
  }
  const intent = config.get(PDFName.of('Intent'));
  if (intent !== undefined) plain.set(PDFName.of('Intent'), intent);
  const list = context.obj({ OCGs: groups });
  list.set(CONFIG, plain);
  return list;
}

function append(context: PDFContext, into: PDFDict, key: PDFName, more: PDFDict): void {
  const added = more.lookupMaybe(key, PDFArray);
  if (added === undefined) return;
  const held = into.lookupMaybe(key, PDFArray)?.asArray() ?? [];
  into.set(key, context.obj([...held, ...added.asArray()]));
}

/** Joins the source's layer list to the target's. `copier` is the one that copied the pages. */
export function carryLayers(
  target: PDFDocument,
  source: PDFDocument,
  copier: PDFObjectCopier
): void {
  const list = layerList(source);
  if (list === undefined) return;
  const copied = copier.copy(list);
  const groups = brought.get(target) ?? new Set<string>();
  for (const group of refsIn(target.context, copied.get(GROUPS))) groups.add(group.tag);
  brought.set(target, groups);
  const held = layerList(target);
  if (held === undefined) {
    target.catalog.set(LAYERS, copied);
    return;
  }
  const config = held.lookup(CONFIG, PDFDict);
  const more = copied.lookup(CONFIG, PDFDict);
  append(target.context, held, GROUPS, copied);
  for (const key of [OFF, ...LISTS]) append(target.context, config, key, more);
  target.catalog.set(LAYERS, held);
}

/** Deeper than any layer panel. A damaged list can also contain itself. */
const MAX_DEPTH = 32;

/** The value without the groups that go; undefined for a list with none of its groups left. */
function without(
  context: PDFContext,
  value: PDFObject,
  goes: ReadonlySet<string>,
  depth = 0
): PDFObject | undefined {
  if (depth > MAX_DEPTH) return undefined;
  if (value instanceof PDFRef && goes.has(value.tag)) return undefined;
  const target = context.lookup(value);
  if (target instanceof PDFArray) {
    const kept = target.asArray().flatMap((each) => without(context, each, goes, depth + 1) ?? []);
    // A heading in the layer panel goes with the last layer under it.
    const hasLayer = kept.some((each) => each instanceof PDFRef || each instanceof PDFArray);
    return hasLayer ? context.obj(kept) : undefined;
  }
  // An automatic state: { /Event /Print /Category [...] /OCGs [...] }.
  if (!(target instanceof PDFDict) || !target.has(GROUPS)) return value;
  const kept = without(context, target.get(GROUPS) as PDFObject, goes, depth + 1);
  if (kept === undefined) return undefined;
  const state = target.clone(context);
  state.set(GROUPS, kept);
  return state;
}

/** Takes off the list every carried layer no page of `target` uses. Call once its resources are trimmed. */
export function settleLayers(target: PDFDocument): void {
  const carried = brought.get(target);
  const list = dictAt(target.catalog, 'OCProperties');
  if (carried === undefined || list === undefined) return;
  brought.delete(target);
  const { context } = target;
  const used = reachableTagsFrom(
    context,
    target.getPages().map((page) => page.node)
  );
  const goes = new Set([...carried].filter((tag) => !used.has(tag)));
  const groups = without(context, list.get(GROUPS) as PDFObject, goes);
  if (groups === undefined) {
    target.catalog.delete(LAYERS);
    return;
  }
  list.set(GROUPS, groups);
  const config = list.lookup(CONFIG, PDFDict);
  for (const key of [OFF, ...LISTS]) {
    const held = config.get(key);
    const kept = held === undefined ? undefined : without(context, held, goes);
    if (kept === undefined) config.delete(key);
    else config.set(key, kept);
  }
}
