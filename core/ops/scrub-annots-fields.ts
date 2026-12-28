/**
 * Form fields whose boxes were on removed pages.
 *
 * A field's answer lives on the field, not on its boxes, and every box points
 * up at the field. Copying one kept box therefore copies the whole field tree
 * above it, and with it every sibling box and sibling field, wherever they sat.
 * So each tree is settled from the top: a kid that had boxes and kept none is
 * cut from its parent, value, default and appearances included; a field that
 * still has a box on a page keeps its value. A field that never had a box was
 * never on a page, so removing pages does not concern it and it is left alone.
 */

import { PDFDict, PDFName } from 'pdf-lib';
import type { PDFArray, PDFContext, PDFDocument } from 'pdf-lib';
import { arrayEntry, dictEntry, isAnnotation, isWidget, nameEntry } from './scrub-annots-kinds';

export interface FieldCuts {
  /** Field-tree members to cut: fields and the boxes that went with them. */
  cut: Set<PDFDict>;
  /** Fields (dicts with a name or a type) among them. */
  fieldsDropped: number;
}

interface Outcome {
  /** The subtree held at least one box. */
  hadBox: boolean;
  /** At least one of those boxes is still on a page. */
  keeps: boolean;
}

interface Walk {
  context: PDFContext;
  keepers: ReadonlySet<PDFDict>;
  cut: Set<PDFDict>;
  settled: Map<PDFDict, Outcome>;
}

/**
 * The fields above a box, nearest first. Fields never carry a /Type, so the
 * climb stops at anything that does rather than wander into a page tree.
 */
function ancestorsOf(context: PDFContext, dict: PDFDict): PDFDict[] {
  const chain: PDFDict[] = [];
  for (let parent = dictEntry(context, dict, 'Parent'); parent !== undefined;) {
    if (chain.includes(parent) || nameEntry(parent, 'Type') !== undefined) break;
    chain.push(parent);
    parent = dictEntry(context, parent, 'Parent');
  }
  return chain;
}

/** /FT is inheritable: a radio button's type can sit on its parent. */
function fieldType(context: PDFContext, dict: PDFDict): string | undefined {
  for (const node of [dict, ...ancestorsOf(context, dict)]) {
    const type = nameEntry(node, 'FT');
    if (type !== undefined) return type;
  }
  return undefined;
}

function fieldRoots(document: PDFDocument, widgets: readonly PDFDict[]): Set<PDFDict> {
  const { context } = document;
  const roots = new Set<PDFDict>();
  const form = dictEntry(context, document.catalog, 'AcroForm');
  const fields = form === undefined ? undefined : arrayEntry(context, form, 'Fields');
  for (const entry of fields?.asArray() ?? []) {
    const field = context.lookup(entry);
    if (field instanceof PDFDict) roots.add(field);
  }
  for (const widget of widgets) roots.add(ancestorsOf(context, widget).at(-1) ?? widget);
  return roots;
}

/**
 * The on-states the remaining boxes of a button field can show, or undefined
 * when its kids are fields rather than boxes (the value is not about them).
 */
function boxStates(context: PDFContext, kids: PDFArray): Set<string> | undefined {
  const states = new Set<string>();
  for (const entry of kids.asArray()) {
    const kid = context.lookup(entry);
    if (!(kid instanceof PDFDict) || kid.has(PDFName.of('Kids'))) return undefined;
    const appearances = dictEntry(context, kid, 'AP');
    const normal = appearances === undefined ? undefined : dictEntry(context, appearances, 'N');
    for (const state of normal?.keys() ?? []) states.add(state.decodeText());
  }
  return states;
}

/**
 * A radio group's value names the box that was ticked. When that box was on a
 * removed page, the value is the answer given there: it goes back to Off.
 */
function settleButtonValue(context: PDFContext, field: PDFDict, kids: PDFArray): void {
  const states = boxStates(context, kids);
  if (states === undefined) return;
  for (const key of ['V', 'DV']) {
    const value = nameEntry(field, key);
    if (value === undefined || value === 'Off' || states.has(value)) continue;
    field.set(PDFName.of(key), PDFName.of('Off'));
  }
}

/**
 * Removes kids by index. A button field's /Opt holds one export value per kid,
 * in order, so it loses the same entries; left alone it would hand the kept
 * boxes the removed ones' values, and keep the removed options' text.
 */
function dropKids(walk: Walk, field: PDFDict, kids: PDFArray, doomed: readonly number[]): void {
  const isButton = fieldType(walk.context, field) === 'Btn';
  const options = arrayEntry(walk.context, field, 'Opt');
  const alignOptions = isButton && options !== undefined && options.size() === kids.size();
  for (const index of [...doomed].reverse()) {
    kids.remove(index);
    if (alignOptions) options.remove(index);
  }
  if (isButton) settleButtonValue(walk.context, field, kids);
}

function settleKids(walk: Walk, field: PDFDict, kids: PDFArray): Outcome {
  const outcome: Outcome = { hadBox: false, keeps: walk.keepers.has(field) };
  const doomed: number[] = [];
  kids.asArray().forEach((entry, index) => {
    const kid = walk.context.lookup(entry);
    if (!(kid instanceof PDFDict)) return;
    const result = settle(walk, kid);
    outcome.hadBox ||= result.hadBox;
    if (result.hadBox && !result.keeps) {
      doomed.push(index);
      walk.cut.add(kid);
    } else {
      outcome.keeps ||= result.keeps;
    }
  });
  if (doomed.length > 0) dropKids(walk, field, kids, doomed);
  return outcome;
}

function settle(walk: Walk, node: PDFDict): Outcome {
  const known = walk.settled.get(node);
  if (known !== undefined) return known;
  // Provisional answer first: a field tree that loops back on itself ends here.
  walk.settled.set(node, { hadBox: false, keeps: walk.keepers.has(node) });
  const kids = arrayEntry(walk.context, node, 'Kids');
  const outcome =
    kids === undefined || kids.size() === 0
      ? {
          hadBox: node.has(PDFName.of('Rect')) || isAnnotation(node),
          keeps: walk.keepers.has(node),
        }
      : settleKids(walk, node, kids);
  walk.settled.set(node, outcome);
  return outcome;
}

function isFieldDict(dict: PDFDict): boolean {
  return dict.has(PDFName.of('T')) || dict.has(PDFName.of('FT'));
}

/**
 * Settles every field tree in the document: those the form lists and those
 * reachable only through a box's /Parent chain (a copied page brings fields
 * along without the form that listed them). `kept` are the annotations still
 * on a page; `widgets` every box the document holds. Prunes /Kids (and a
 * button's /Opt) in place and returns what else must be cut.
 */
export function planFieldCuts(
  document: PDFDocument,
  kept: ReadonlySet<PDFDict>,
  widgets: readonly PDFDict[]
): FieldCuts {
  const { context } = document;
  const keepers = new Set(kept);
  for (const dict of kept) {
    if (isWidget(dict)) for (const field of ancestorsOf(context, dict)) keepers.add(field);
  }
  const walk: Walk = { context, keepers, cut: new Set(), settled: new Map() };
  for (const root of fieldRoots(document, widgets)) {
    const outcome = settle(walk, root);
    if (outcome.hadBox && !outcome.keeps) walk.cut.add(root);
  }
  return { cut: walk.cut, fieldsDropped: [...walk.cut].filter(isFieldDict).length };
}
