/**
 * The interactive form travels with its pages.
 *
 * pdf-lib's page copier brings a page's form boxes and, through each box's
 * /Parent, the field tree above it – but not the document's /AcroForm, which
 * lists the fields and holds the form-wide font (/DA, /DR), NeedAppearances and
 * the calculation order. Without it no reader treats the boxes as a form:
 * pdf.js lists no fields, Fill Forms has nothing to fill, pdf-lib finds no
 * field by name. So Delete, Extract, Split, Insert and Combine copy their
 * pages through `copyPagesWithForm`, which copies the source's form entries
 * with the SAME copier as the pages – the listed fields are then the very
 * objects the boxes point up at – and folds them into the result's form. Only
 * top-level fields with a box on a copied page are listed, so no empty form is
 * ever made; scrub-copied.ts then cuts, as before, the fields lower down whose
 * boxes all stayed behind (from /Fields and /CO too). How a copied form joins
 * the result's – renames, form-wide settings, XFA – is form-fold.ts.
 */

import { PDFArray, PDFDict, PDFName, PDFObjectCopier, PDFPage, PDFRef } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject } from 'pdf-lib';
import { countOf } from '@shared/plural';
import { destinationArray, destinationPageOf } from './bookmarks-read';
import { linkActions } from './scrub-items-links';
import { nameAt, pageNumbersByRef } from './scrub-items-trees';
import { foldForm, type CopiedForm } from './form-fold';
import { carryLayers } from './layer-carry';

const ACRO_FORM = PDFName.of('AcroForm');
const FIELDS = PDFName.of('Fields');
const ORDER = PDFName.of('CO');
const TITLE = PDFName.of('T');
const KIDS = PDFName.of('Kids');

/** Form-wide entries other than the field list and calculation order. */
const SETTINGS = ['DA', 'DR', 'NeedAppearances', 'SigFlags', 'Q'] as const;

export interface CopiedPages {
  pages: PDFPage[];
  /** Fields that take an answer, renamed so two copies of a form do not share answers. */
  fieldsRenamed: number;
}

function refsIn(form: PDFDict, key: PDFName): PDFRef[] {
  const array = form.lookupMaybe(key, PDFArray)?.asArray() ?? [];
  return array.filter((entry): entry is PDFRef => entry instanceof PDFRef);
}

function kidsOf(context: PDFContext, node: PDFDict): PDFDict[] {
  const kids = node.lookupMaybe(KIDS, PDFArray)?.asArray() ?? [];
  return kids.map((kid) => context.lookup(kid)).filter((kid) => kid instanceof PDFDict);
}

/** The form boxes (widgets) the copied pages show, as the source's own objects. */
function boxesOn(source: PDFDocument, indices: readonly number[]): Set<PDFDict> {
  const boxes = new Set<PDFDict>();
  for (const index of indices) {
    for (const entry of source.getPage(index).node.Annots()?.asArray() ?? []) {
      const annotation = source.context.lookup(entry);
      if (annotation instanceof PDFDict) boxes.add(annotation);
    }
  }
  return boxes;
}

/**
 * How many fields that take an answer under `node` have a box on the copied
 * pages; a field whose boxes all stayed behind is cut later and is not counted.
 */
function answersShown(context: PDFContext, node: PDFDict, boxes: ReadonlySet<PDFDict>): number {
  const kids = kidsOf(context, node);
  const fields = kids.filter((kid) => kid.has(TITLE));
  if (fields.length > 0) {
    return fields.reduce((total, kid) => total + answersShown(context, kid, boxes), 0);
  }
  return boxes.has(node) || kids.some((kid) => boxes.has(kid)) ? 1 : 0;
}

/** The top-level field a field or box belongs to. */
function rootOf(context: PDFContext, ref: PDFRef): PDFRef {
  let current = ref;
  const seen = new Set<string>([ref.tag]);
  for (;;) {
    const parent = context.lookupMaybe(current, PDFDict)?.get(PDFName.of('Parent'));
    // A /Parent loop in a damaged file ends the climb rather than spinning.
    if (!(parent instanceof PDFRef) || seen.has(parent.tag)) return current;
    seen.add(parent.tag);
    current = parent;
  }
}

interface ShownForm {
  form: CopiedForm;
  /** Answers shown on the copied pages, by the copied top-level field's tag. */
  answers: Map<string, number>;
}

/** The source's form entries for the fields the copied pages show, copied by `copier`. */
function copyShownForm(
  source: PDFDocument,
  boxes: ReadonlySet<PDFDict>,
  copier: PDFObjectCopier
): ShownForm | undefined {
  const form = source.catalog.lookupMaybe(ACRO_FORM, PDFDict);
  if (form === undefined) return undefined;
  const { context } = source;
  const answers = new Map<string, number>();
  const shown = refsIn(form, FIELDS).filter((ref) => {
    const root = context.lookupMaybe(ref, PDFDict);
    const count = root === undefined ? 0 : answersShown(context, root, boxes);
    if (count > 0) answers.set(copier.copy(ref).tag, count);
    return count > 0;
  });
  if (shown.length === 0) return undefined;
  const roots = new Set(shown.map((ref) => ref.tag));
  const settings = new Map<string, PDFObject>();
  for (const key of SETTINGS) {
    const value = form.get(PDFName.of(key));
    if (value !== undefined) settings.set(key, copier.copy(value));
  }
  const order = refsIn(form, ORDER).filter((ref) => roots.has(rootOf(context, ref).tag));
  return {
    form: {
      fields: shown.map((ref) => copier.copy(ref)),
      order: order.map((ref) => copier.copy(ref)),
      settings,
    },
    answers,
  };
}

// The destination name belongs to the source. Insert may even have a
// different page under that name. A reference follows the usual page remap.
function prepareLinks(source: PDFDocument, boxes: ReadonlySet<PDFDict>): void {
  const numbers = pageNumbersByRef(source);
  function bind(holder: PDFDict, key: PDFName): void {
    if (!holder.has(key)) return;
    const array = destinationArray(source, holder.get(key));
    const page = destinationPageOf(source, array, numbers);
    if (!array || page === undefined) {
      holder.delete(key);
      return;
    }
    const explicit = array.clone();
    explicit.set(0, source.getPage(page - 1).ref);
    holder.set(key, explicit);
  }
  for (const link of boxes) {
    if (nameAt(link, 'Subtype') !== 'Link') continue;
    bind(link, PDFName.of('Dest'));
    for (const action of linkActions(source.context, link)) {
      if (nameAt(action, 'S') !== 'GoTo') continue;
      // The structure destination can reach the entire source tag tree.
      action.delete(PDFName.of('SD'));
      bind(action, PDFName.of('D'));
    }
  }
}

/**
 * `target.copyPages`, plus the form those pages show, folded into the target's
 * form, and their layers (layer-carry.ts). `indices` are zero-based and checked against the source; `fileNumber`
 * is the source's 1-based place in a combine, used for the rename suffix.
 */
export async function copyPagesAndForm(
  target: PDFDocument,
  source: PDFDocument,
  indices: readonly number[],
  fileNumber: number
): Promise<CopiedPages> {
  await source.flush();
  const copier = PDFObjectCopier.for(source.context, target.context);
  const sourcePages = source.getPages();
  const selected = indices.map((index) => {
    const page = sourcePages[index];
    if (page === undefined) {
      const pages = countOf(sourcePages.length, 'page');
      throw new RangeError(`Page ${index + 1} is not one of the document's ${pages}.`);
    }
    return page;
  });
  const boxes = boxesOn(source, indices);
  prepareLinks(source, boxes);
  const pages = selected.map((page) => {
    const node = copier.copy(page.node);
    return PDFPage.of(node, target.context.register(node), target);
  });
  carryLayers(target, source, copier);
  const shown = copyShownForm(source, boxes, copier);
  if (shown === undefined) return { pages, fieldsRenamed: 0 };
  const renamed = foldForm(target, shown.form, fileNumber);
  const fieldsRenamed = renamed.reduce(
    (total, ref) => total + (shown.answers.get(ref.tag) ?? 0),
    0
  );
  return { pages, fieldsRenamed };
}

/** `target.copyPages` with the form those pages show – for a document made of one source. */
export async function copyPagesWithForm(
  target: PDFDocument,
  source: PDFDocument,
  indices: readonly number[]
): Promise<PDFPage[]> {
  return (await copyPagesAndForm(target, source, indices, 1)).pages;
}
