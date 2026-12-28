/**
 * The form's default resources (/AcroForm /DR) hold only what a field still
 * uses (red team round 4, R4-C1).
 *
 * /DR is the form-wide font list a field's default appearance (/DA, such as
 * "/Helv 10 Tf 0 g") names, and that a reader draws with when it builds a
 * field's appearance. form-carry.ts copies it with the form; whole, it kept a
 * picture that only the removed page's field drew. So every save keeps an
 * entry only when something names it: the /DA of the form, of any field or of
 * any note or box on a page, or the drawing of an appearance that has no
 * resources of its own (a reader looks names up in /DR then). Keys that are
 * no resource category (an /Encoding) stay.
 */

import { PDFArray, PDFDict, PDFHexString, PDFName, PDFStream, PDFString } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject } from 'pdf-lib';
import { tokenize } from '../edit/content-lexer';
import { decodedStream } from './scrub-content';
import { RESOURCE_CATEGORIES, nameReadings } from './scrub-resources-names';

const DR = PDFName.of('DR');
const DA = PDFName.of('DA');
const CATEGORIES = new Set<string>(RESOURCE_CATEGORIES);
const NAME_IN_TEXT = /\/([^\s/[\]()<>{}%]+)/g;

function formOf(document: PDFDocument): PDFDict | undefined {
  return document.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
}

function textOf(value: PDFObject | undefined): string {
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : '';
}

/** The names a default appearance string mentions. */
function addAppearanceNames(context: PDFContext, holder: PDFDict, into: Set<string>): void {
  for (const match of textOf(context.lookup(holder.get(DA))).matchAll(NAME_IN_TEXT)) {
    for (const reading of nameReadings(match[1] ?? '')) into.add(reading);
  }
}

/** The names an appearance without resources of its own draws with. */
function addDrawingNames(stream: PDFStream, into: Set<string>): void {
  if (stream.dict.has(PDFName.Resources)) return;
  const bytes = decodedStream(stream);
  if (bytes === null) return;
  for (const token of tokenize(bytes)) {
    if (token.kind === 'name') for (const reading of nameReadings(token.text)) into.add(reading);
  }
}

function appearanceStreams(context: PDFContext, annotation: PDFDict): PDFStream[] {
  const appearance = context.lookup(annotation.get(PDFName.of('AP')));
  if (!(appearance instanceof PDFDict)) return [];
  return ['N', 'R', 'D'].flatMap((kind) => {
    const entry = context.lookup(appearance.get(PDFName.of(kind)));
    if (entry instanceof PDFStream) return [entry];
    if (!(entry instanceof PDFDict)) return [];
    return entry
      .values()
      .map((state) => context.lookup(state))
      .filter((state): state is PDFStream => state instanceof PDFStream);
  });
}

/** Field nodes under /Fields, through /Kids, each once. */
function fieldNodes(context: PDFContext, form: PDFDict): PDFDict[] {
  const seen = new Set<PDFDict>();
  const pending = [...(form.lookupMaybe(PDFName.of('Fields'), PDFArray)?.asArray() ?? [])];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const node = context.lookup(next);
    if (!(node instanceof PDFDict) || seen.has(node)) continue;
    seen.add(node);
    pending.push(...(node.lookupMaybe(PDFName.of('Kids'), PDFArray)?.asArray() ?? []));
  }
  return [...seen];
}

function pageAnnotations(document: PDFDocument): PDFDict[] {
  const { context } = document;
  return document
    .getPages()
    .flatMap((page) =>
      (page.node.Annots()?.asArray() ?? [])
        .map((entry) => context.lookup(entry))
        .filter((entry): entry is PDFDict => entry instanceof PDFDict)
    );
}

/** Every name a field, a box or a note may look up in /DR. */
function namesUsed(document: PDFDocument, form: PDFDict): Set<string> {
  const { context } = document;
  const names = new Set<string>();
  addAppearanceNames(context, form, names);
  for (const holder of [...fieldNodes(context, form), ...pageAnnotations(document)]) {
    addAppearanceNames(context, holder, names);
    for (const stream of appearanceStreams(context, holder)) addDrawingNames(stream, names);
  }
  return names;
}

interface Trimmed {
  dict: PDFDict;
  dropped: number;
}

function trimmedDefaults(context: PDFContext, resources: PDFDict, used: Set<string>): Trimmed {
  const dict = PDFDict.withContext(context);
  let dropped = 0;
  for (const [key, value] of resources.entries()) {
    const category = context.lookup(value);
    if (!CATEGORIES.has(key.decodeText()) || !(category instanceof PDFDict)) {
      dict.set(key, value);
      continue;
    }
    const kept = category.entries().filter(([name]) => used.has(name.decodeText()));
    dropped += category.entries().length - kept.length;
    if (kept.length === 0) continue;
    const trimmed = PDFDict.withContext(context);
    for (const [name, entry] of kept) trimmed.set(name, entry);
    dict.set(key, trimmed);
  }
  return { dict, dropped };
}

function trimFor(document: PDFDocument): { form: PDFDict; trimmed: Trimmed } | null {
  // Encrypted strings cannot be read as names: nothing is judged.
  if (document.isEncrypted) return null;
  const form = formOf(document);
  const resources = form?.lookupMaybe(DR, PDFDict);
  if (form === undefined || resources === undefined) return null;
  const used = namesUsed(document, form);
  return { form, trimmed: trimmedDefaults(document.context, resources, used) };
}

/** Drops every /DR entry nothing names. Returns how many went. */
export function trimFormResources(document: PDFDocument): number {
  const found = trimFor(document);
  if (found === null || found.trimmed.dropped === 0) return 0;
  found.form.set(DR, found.trimmed.dict);
  return found.trimmed.dropped;
}

/** The write guard: /DR entries nothing names. Changes nothing. */
export function unusedFormResources(document: PDFDocument): number {
  return trimFor(document)?.trimmed.dropped ?? 0;
}
