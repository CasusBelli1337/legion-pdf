/**
 * Every stream of drawing instructions a document's pages reach: each page's
 * /Contents, the reusable graphics (form XObjects), tiling patterns, Type 3
 * glyph procedures and soft-mask groups reached through any resource
 * dictionary (nested, and whether or not anything draws them – a comment is
 * readable from the file either way), and the appearance streams of the
 * page's notes and form fields.
 *
 * For each stream it records where it sits (so a rewritten stream goes back
 * in its place), the resources its inline pictures' colour spaces resolve in,
 * and which pages reach it (so a stream that cannot be checked names them).
 */

import { PDFArray, PDFDict, PDFName, PDFStream } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFPageLeaf } from 'pdf-lib';

/** Where a stream is held: a dictionary entry or an array element. */
export type Slot = { holder: PDFDict; key: PDFName } | { holder: PDFArray; index: number };

export interface DrawingStream {
  stream: PDFStream;
  slots: Slot[];
  /** Where inline pictures' named colour spaces resolve: its own, else whatever draws it. */
  resources: PDFDict | undefined;
  /** 1-based pages that reach it. */
  pages: Set<number>;
  /** A part of a page's /Contents that another part follows. */
  continued: boolean;
}

export interface DrawingStreams {
  streams: Map<PDFStream, DrawingStream>;
  /** Each page's /Contents parts: one logical stream, so one unreadable part holds back all. */
  pageParts: PDFStream[][];
}

interface Found {
  stream: PDFStream;
  slot: Slot;
  resources: PDFDict | undefined;
}

/** What one resource category entry holds that draws: none, one stream, or many. */
type Visit = (context: PDFContext, holder: PDFDict, key: PDFName, parent: PDFDict) => Found[];

function dictAt(context: PDFContext, holder: PDFDict, key: PDFName): PDFDict | undefined {
  const value = context.lookup(holder.get(key));
  return value instanceof PDFDict ? value : undefined;
}

function streamAt(context: PDFContext, holder: PDFDict, key: PDFName): PDFStream | undefined {
  const value = context.lookup(holder.get(key));
  return value instanceof PDFStream ? value : undefined;
}

function nameAt(dict: PDFDict, key: string): string {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFName ? value.decodeText() : '';
}

function owned(
  context: PDFContext,
  stream: PDFStream,
  slot: Slot,
  parent: PDFDict | undefined
): Found {
  return { stream, slot, resources: dictAt(context, stream.dict, PDFName.Resources) ?? parent };
}

function streamsIn(context: PDFContext, holder: PDFDict, resources?: PDFDict): Found[] {
  return holder.keys().flatMap((key) => {
    const stream = streamAt(context, holder, key);
    return stream === undefined ? [] : [owned(context, stream, { holder, key }, resources)];
  });
}

const form: Visit = (context, holder, key, parent) => {
  const stream = streamAt(context, holder, key);
  if (stream === undefined || nameAt(stream.dict, 'Subtype') !== 'Form') return [];
  return [owned(context, stream, { holder, key }, parent)];
};

// Only a tiling pattern is a stream; a shading pattern is a plain dictionary.
const tiling: Visit = (context, holder, key, parent) => {
  const stream = streamAt(context, holder, key);
  return stream === undefined ? [] : [owned(context, stream, { holder, key }, parent)];
};

/** Every glyph procedure of a Type 3 font, used or not. */
const type3: Visit = (context, holder, key, parent) => {
  const font = dictAt(context, holder, key);
  if (font === undefined || nameAt(font, 'Subtype') !== 'Type3') return [];
  const procs = dictAt(context, font, PDFName.of('CharProcs'));
  const resources = dictAt(context, font, PDFName.Resources) ?? parent;
  return procs === undefined ? [] : streamsIn(context, procs, resources);
};

/** A soft mask's transparency group: a form drawn to make the mask. */
const softMask: Visit = (context, holder, key, parent) => {
  const state = dictAt(context, holder, key);
  const mask = state === undefined ? undefined : dictAt(context, state, PDFName.of('SMask'));
  const group = mask === undefined ? undefined : streamAt(context, mask, PDFName.of('G'));
  if (mask === undefined || group === undefined) return [];
  return [owned(context, group, { holder: mask, key: PDFName.of('G') }, parent)];
};

const VISITS: ReadonlyArray<[string, Visit]> = [
  ['XObject', form],
  ['Pattern', tiling],
  ['Font', type3],
  ['ExtGState', softMask],
];

function foundIn(context: PDFContext, resources: PDFDict): Found[] {
  return VISITS.flatMap(([category, visit]) => {
    const holder = dictAt(context, resources, PDFName.of(category));
    if (holder === undefined) return [];
    return holder.keys().flatMap((key) => visit(context, holder, key, resources));
  });
}

/** Everything that draws, reached from one resource dictionary through any depth of nesting. */
function reachedFrom(context: PDFContext, root: PDFDict): Found[] {
  const found: Found[] = [];
  const seen = new Set<PDFDict>([root]);
  const pending = [root];
  for (let resources = pending.pop(); resources !== undefined; resources = pending.pop()) {
    for (const each of foundIn(context, resources)) {
      found.push(each);
      if (each.resources === undefined || seen.has(each.resources)) continue;
      seen.add(each.resources);
      pending.push(each.resources);
    }
  }
  return found;
}

function contentParts(context: PDFContext, node: PDFPageLeaf, resources?: PDFDict): Found[] {
  const contents = context.lookup(node.get(PDFName.Contents));
  if (contents instanceof PDFStream) {
    return [{ stream: contents, slot: { holder: node, key: PDFName.Contents }, resources }];
  }
  if (!(contents instanceof PDFArray)) return [];
  return contents.asArray().flatMap((entry, index) => {
    const part = context.lookup(entry);
    if (!(part instanceof PDFStream)) return [];
    return [{ stream: part, slot: { holder: contents, index }, resources }];
  });
}

/** Normal, rollover and down appearances; each a stream or a stream per state. */
const APPEARANCE_KINDS = ['N', 'R', 'D'].map((kind) => PDFName.of(kind));

function appearances(context: PDFContext, node: PDFPageLeaf): Found[] {
  const annotations = context.lookup(node.get(PDFName.Annots));
  if (!(annotations instanceof PDFArray)) return [];
  return annotations.asArray().flatMap((entry) => {
    const annotation = context.lookup(entry);
    const shown =
      annotation instanceof PDFDict ? dictAt(context, annotation, PDFName.of('AP')) : undefined;
    if (shown === undefined) return [];
    return APPEARANCE_KINDS.flatMap((kind) => {
      const single = streamAt(context, shown, kind);
      if (single !== undefined)
        return [owned(context, single, { holder: shown, key: kind }, undefined)];
      const states = dictAt(context, shown, kind);
      return states === undefined ? [] : streamsIn(context, states);
    });
  });
}

function sameSlot(one: Slot, other: Slot): boolean {
  if (one.holder !== other.holder) return false;
  return 'key' in one
    ? 'key' in other && one.key === other.key
    : 'index' in other && one.index === other.index;
}

function record(streams: Map<PDFStream, DrawingStream>, found: Found, page: number): DrawingStream {
  let entry = streams.get(found.stream);
  if (entry === undefined) {
    entry = {
      stream: found.stream,
      slots: [],
      resources: found.resources,
      pages: new Set(),
      continued: false,
    };
    streams.set(found.stream, entry);
  }
  if (!entry.slots.some((slot) => sameSlot(slot, found.slot))) entry.slots.push(found.slot);
  entry.pages.add(page);
  return entry;
}

function pageResources(node: PDFPageLeaf): PDFDict | undefined {
  try {
    return node.Resources();
  } catch {
    // Not a dictionary where one belongs: nothing is reached through it.
    return undefined;
  }
}

/** Reaching from a dictionary once, however many pages share it (LibreOffice and FPDF do). */
function reachedOnce(context: PDFContext): (root: PDFDict) => Found[] {
  const memo = new Map<PDFDict, Found[]>();
  return (root) => {
    let found = memo.get(root);
    if (found === undefined) {
      found = reachedFrom(context, root);
      memo.set(root, found);
    }
    return found;
  };
}

/** Every drawing stream the document's pages reach. */
export function drawingStreams(document: PDFDocument): DrawingStreams {
  const { context } = document;
  const streams = new Map<PDFStream, DrawingStream>();
  const reached = reachedOnce(context);
  const pageParts = document.getPages().map(({ node }, index) => {
    const resources = pageResources(node);
    const parts = contentParts(context, node, resources);
    const shown = appearances(context, node);
    const roots = [resources, ...shown.map((each) => each.resources)];
    const fromRoots = roots.flatMap((root) => (root === undefined ? [] : reached(root)));
    for (const found of [...shown, ...fromRoots]) record(streams, found, index + 1);
    const entries = parts.map((part) => record(streams, part, index + 1));
    for (const entry of entries.slice(0, -1)) entry.continued = true;
    return entries.map((entry) => entry.stream);
  });
  return { streams, pageParts };
}
