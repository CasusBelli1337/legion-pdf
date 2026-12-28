/**
 * "Remove hidden information": the `%` comments in drawing instructions.
 *
 * A comment draws nothing, so no viewer shows it, yet anyone can read it from
 * the file – a note a producer or a person left in a page, a reusable graphic,
 * a Type 3 glyph never used, or a form field's appearance. Each stream holding
 * a comment is decoded, its comments are cut (scrub-content-comments-lex.ts),
 * and it is written back compressed in its own place with every other
 * dictionary entry kept. Every other byte of the instructions stays the same,
 * so every page draws exactly as before. A stream that cannot be decoded or
 * read with certainty is left as it was, and the pages reaching it are named.
 */

import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject } from 'pdf-lib';
import { decodedStream } from './scrub-content';
import { commentRanges, withoutComments, type CommentRange } from './scrub-content-comments-lex';
import { drawingStreams, type DrawingStream } from './scrub-content-comments-walk';
import { spaceComponents } from './scrub-resources-image';
import type { ComponentsOf } from './scrub-resources-inline';
import { nameReadings } from './scrub-resources-names';

export interface CommentStrip {
  /** Streams rewritten because they held at least one comment. */
  streamsRewritten: number;
  commentsRemoved: number;
  /** 1-based pages owning a drawing stream that could not be decoded or lexed with certainty: left as it was, to be named "could not check". */
  couldNotCheckPages: number[];
}

/** pdf-lib's Flate decoder ignores a predictor, which would hand back the wrong bytes. */
function predicted(context: PDFContext, parameters: PDFObject | undefined): boolean {
  const value = context.lookup(parameters);
  if (value instanceof PDFArray) return value.asArray().some((each) => predicted(context, each));
  const predictor = value instanceof PDFDict ? value.lookup(PDFName.of('Predictor')) : undefined;
  return predictor instanceof PDFNumber && predictor.asNumber() > 1;
}

/** The instructions a stream holds; null when they cannot be read exactly. */
function instructionsOf(stream: PDFStream): Uint8Array | null {
  const { dict } = stream;
  // Data held in another file (/F) is not these bytes at all.
  if (dict.has(PDFName.of('F'))) return null;
  if (predicted(dict.context, dict.get(PDFName.of('DecodeParms')))) return null;
  return decodedStream(stream);
}

function componentsIn(context: PDFContext, resources: PDFDict | undefined): ComponentsOf {
  return (name) => {
    const spaces =
      resources === undefined ? undefined : context.lookup(resources.get(PDFName.of('ColorSpace')));
    if (!(spaces instanceof PDFDict)) return undefined;
    const readings = new Set(nameReadings(name));
    const entry = spaces.entries().find(([key]) => readings.has(key.decodeText()));
    return entry === undefined ? undefined : spaceComponents(context, entry[1]);
  };
}

function commentsOf(context: PDFContext, entry: DrawingStream): CommentRange[] | null {
  const content = instructionsOf(entry.stream);
  return content === null ? null : commentRanges(content, componentsIn(context, entry.resources));
}

/** The same dictionary (bar its old encoding) over the new bytes, Flate-compressed. */
function compressed(context: PDFContext, stream: PDFStream, bytes: Uint8Array): PDFRawStream {
  const dict = stream.dict.clone(context);
  // /DL states the decoded length, which the cut changed.
  for (const stale of ['Filter', 'DecodeParms', 'DL']) dict.delete(PDFName.of(stale));
  const data = context.flateStream(bytes).contents;
  dict.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
  dict.set(PDFName.Length, PDFNumber.of(data.length));
  return PDFRawStream.of(dict, data);
}

function putBack(context: PDFContext, entry: DrawingStream, next: PDFRawStream): void {
  for (const slot of entry.slots) {
    const held = 'key' in slot ? slot.holder.get(slot.key) : slot.holder.get(slot.index);
    if (held instanceof PDFRef) context.assign(held, next);
    else if ('key' in slot) slot.holder.set(slot.key, next);
    else slot.holder.set(slot.index, next);
  }
}

/** Cuts the comments out of one stream; false when that changes nothing. */
function strip(
  context: PDFContext,
  entry: DrawingStream,
  ranges: readonly CommentRange[]
): boolean {
  const content = instructionsOf(entry.stream);
  if (content === null) return false;
  const bytes = withoutComments(content, ranges, entry.continued);
  if (bytes.length === content.length && bytes.every((byte, index) => byte === content[index])) {
    return false;
  }
  putBack(context, entry, compressed(context, entry.stream, bytes));
  return true;
}

/** Parts of a page's /Contents held back because another part of that page cannot be read. */
function heldBack(
  pageParts: readonly PDFStream[][],
  found: Map<PDFStream, CommentRange[] | null>
): Set<PDFStream> {
  const held = new Set<PDFStream>();
  for (const parts of pageParts) {
    if (parts.some((part) => found.get(part) === null)) for (const part of parts) held.add(part);
  }
  return held;
}

/** Takes every `%` comment out of every drawing stream the document's pages reach. */
export function stripContentComments(document: PDFDocument): CommentStrip {
  const pages = document.getPages().map((_page, index) => index + 1);
  // Encrypted bytes cannot be read as instructions; cutting them would corrupt them.
  if (document.isEncrypted)
    return { streamsRewritten: 0, commentsRemoved: 0, couldNotCheckPages: pages };
  const { context } = document;
  const { streams, pageParts } = drawingStreams(document);
  const found = new Map(
    [...streams.values()].map((entry) => [entry.stream, commentsOf(context, entry)])
  );
  const held = heldBack(pageParts, found);
  const result: CommentStrip = { streamsRewritten: 0, commentsRemoved: 0, couldNotCheckPages: [] };
  const unchecked = new Set<number>();
  for (const entry of streams.values()) {
    const ranges = found.get(entry.stream);
    if (ranges === null || ranges === undefined)
      for (const page of entry.pages) unchecked.add(page);
    if (!ranges?.length || held.has(entry.stream) || !strip(context, entry, ranges)) continue;
    result.streamsRewritten += 1;
    result.commentsRemoved += ranges.length;
  }
  result.couldNotCheckPages = [...unchecked].sort((one, other) => one - other);
  return result;
}

const ALTERNATES = PDFName.of('Alternates');

/** Removes /Alternates from every image XObject (alternate versions of a picture no viewer shows on screen). Returns how many pictures had them. */
export function dropImageAlternates(document: PDFDocument): number {
  let pictures = 0;
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFStream) || !object.dict.has(ALTERNATES)) continue;
    const subtype = object.dict.lookup(PDFName.of('Subtype'));
    if (subtype !== PDFName.of('Image')) continue;
    object.dict.delete(ALTERNATES);
    pictures += 1;
  }
  return pictures;
}
