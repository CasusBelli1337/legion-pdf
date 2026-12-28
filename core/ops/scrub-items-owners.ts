/**
 * Everything in a document that draws with instructions: pages, reusable
 * graphics (form XObjects – every annotation's appearance is one), tiling
 * patterns, and Type 3 fonts. Each comes with the resource dictionary its
 * instructions name fonts and properties in, and the instructions decoded.
 *
 * Only what the document still uses is listed. An orphan is dropped by the
 * next save anyway (scrub-reachable.ts), and counting what it names would keep
 * fonts alive that nothing draws with.
 */

import { PDFArray, PDFDict, PDFFlateStream, PDFName, PDFRawStream, PDFStream } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject, PDFPage, PDFRef } from 'pdf-lib';
import { decodeCapped, throwIfTooLarge } from '../streams/decode-capped';
import { nameAt } from './scrub-items-trees';
import { reachableTags } from './scrub-reachable';

export type OwnerKind = 'page' | 'graphic' | 'type3';

export interface ContentOwner {
  kind: OwnerKind;
  /** 1-based page number for a page; null for everything else. */
  page: number | null;
  /** Where a graphic's stream lives, so it can be rewritten in place; null otherwise. */
  ref: PDFRef | null;
  resources: PDFDict | undefined;
  /** False when it has no resources of its own and names things in its caller's. */
  ownResources: boolean;
  /** Its instructions, decoded; null when a filter could not be undone. */
  content: Uint8Array | null;
}

/**
 * A stream's decoded bytes, or null when its filter is not one pdf-lib can
 * undo. One past the size limit stops the operation instead (decode-capped.ts).
 */
function decodedStream(object: PDFObject | undefined): Uint8Array | null {
  try {
    if (object instanceof PDFRawStream) return decodeCapped(object);
    if (object instanceof PDFFlateStream) return object.getUnencodedContents();
  } catch (error) {
    throwIfTooLarge(error);
    return null;
  }
  return null;
}

/** Parts of one logical stream, joined with a line break between them. */
function joined(parts: readonly (Uint8Array | null)[]): Uint8Array | null {
  const present = parts.filter((part): part is Uint8Array => part !== null);
  if (present.length !== parts.length) return null;
  const total = present.reduce((sum, part) => sum + part.length + 1, 0);
  const bytes = new Uint8Array(Math.max(0, total - 1));
  let at = 0;
  for (const part of present) {
    bytes.set(part, at);
    at += part.length;
    if (at < bytes.length) bytes[at] = 0x0a;
    at += 1;
  }
  return bytes;
}

function pageContent(context: PDFContext, page: PDFPage): Uint8Array | null {
  const contents = context.lookup(page.node.get(PDFName.Contents));
  if (contents === undefined) return new Uint8Array();
  const parts = contents instanceof PDFArray ? contents.asArray() : [contents];
  return joined(parts.map((part) => decodedStream(context.lookup(part))));
}

function pageOwners(document: PDFDocument): ContentOwner[] {
  return document.getPages().map((page, index) => ({
    kind: 'page',
    page: index + 1,
    ref: null,
    resources: page.node.Resources(),
    ownResources: true,
    content: pageContent(document.context, page),
  }));
}

/** Form XObjects, appearance streams and tiling patterns: streams that draw. */
function drawsItself(dict: PDFDict): boolean {
  const subtype = nameAt(dict, 'Subtype');
  if (subtype === 'Image') return false;
  return subtype === 'Form' || dict.has(PDFName.Resources) || dict.has(PDFName.of('BBox'));
}

function ownerOf(
  kind: OwnerKind,
  ref: PDFRef | null,
  holder: PDFDict,
  content: Uint8Array | null
): ContentOwner {
  const resources = holder.lookupMaybe(PDFName.Resources, PDFDict);
  return { kind, page: null, ref, resources, ownResources: resources !== undefined, content };
}

function isType3(object: PDFObject | undefined): object is PDFDict {
  return object instanceof PDFDict && nameAt(object, 'Subtype') === 'Type3';
}

function type3Owner(context: PDFContext, font: PDFDict): ContentOwner {
  const procs = font.lookupMaybe(PDFName.of('CharProcs'), PDFDict)?.values() ?? [];
  const content = joined(procs.map((proc) => decodedStream(context.lookup(proc))));
  return ownerOf('type3', null, font, content);
}

/** Type 3 fonts listed directly (not by reference) inside an owner's font list. */
function directType3Fonts(owners: readonly ContentOwner[]): PDFDict[] {
  return owners.flatMap((owner) => {
    const fonts = owner.resources?.lookupMaybe(PDFName.Font, PDFDict);
    return (fonts?.values() ?? []).filter(isType3);
  });
}

/** Every page, graphic and Type 3 font the document still uses. */
export function contentOwners(document: PDFDocument): ContentOwner[] {
  const { context } = document;
  const reached = reachableTags(context);
  const owners = pageOwners(document);
  const type3 = new Set<PDFDict>();
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!reached.has(ref.tag)) continue;
    if (object instanceof PDFStream && drawsItself(object.dict)) {
      owners.push(ownerOf('graphic', ref, object.dict, decodedStream(object)));
    } else if (isType3(object)) type3.add(object);
  }
  for (const font of directType3Fonts(owners)) type3.add(font);
  for (const font of type3) owners.push(type3Owner(context, font));
  return owners;
}
