/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * Documents with notes hidden in `%` comments wherever drawing instructions
 * live: a page, a reusable graphic inside another, a Type 3 glyph nothing
 * draws, a tiling pattern, a soft mask, and a form field's appearances. Every
 * hidden note carries the ZQX-SECRET marker; every `%` that is NOT a comment
 * (inside strings and picture data) carries none, so a test can tell them apart.
 */

import { PDFDocument, PDFName, PDFStream, StandardFonts } from 'pdf-lib';
import type { PDFContext, PDFObject, PDFRef, PDFDict } from 'pdf-lib';
import { tokenize } from '../edit/content-lexer';
import { decodedStream } from './scrub-content';

export const SECRET = 'ZQX-SECRET';

/** pdf-lib's literal dictionary type, which it does not export. */
type Literal = NonNullable<Parameters<PDFContext['stream']>[1]>;

export const latin1 = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text, 'latin1'));
export const text = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');

export function dict(context: PDFContext, entries: Record<string, unknown>): PDFDict {
  return context.obj(entries as Literal);
}

export function stream(
  context: PDFContext,
  content: string | Uint8Array,
  entries: Record<string, unknown> = {}
): PDFRef {
  return context.register(context.stream(content, entries as Literal));
}

/** A compressed stream, the way real producers write them. */
export function flated(
  context: PDFContext,
  content: string,
  entries: Record<string, unknown> = {}
): PDFRef {
  return context.register(context.flateStream(content, entries as Literal));
}

export function form(context: PDFContext, content: string, resources?: PDFObject): PDFRef {
  const entries: Record<string, unknown> = {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [0, 0, 300, 300],
    Matrix: [1, 0, 0, 1, 5, 5],
    AshfordNote: 'kept',
  };
  if (resources !== undefined) entries.Resources = resources;
  return flated(context, content, entries);
}

/** A Type 3 font: glyph `a` is drawn by the page, glyph `z` by nothing at all. */
export function type3Font(context: PDFContext): PDFRef {
  const used = flated(context, '750 0 0 0 750 750 d1\n0 0 750 750 re f');
  const unused = flated(context, `500 0 0 0 500 700 d1 % ${SECRET} glyph\n0 0 1 1 re f`);
  return context.register(
    dict(context, {
      Type: 'Font',
      Subtype: 'Type3',
      FontBBox: [0, 0, 750, 750],
      FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      CharProcs: { a: used, z: unused },
      Encoding: { Type: 'Encoding', Differences: [97, 'a', 'z'] },
      FirstChar: 97,
      LastChar: 98,
      Widths: [750, 500],
      Resources: {},
    })
  );
}

/** A widget with an on/off appearance per state plus a rollover, each with a hidden note. */
export function widget(context: PDFContext): PDFRef {
  const box = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 20, 20], Resources: {} };
  const on = flated(context, `% ${SECRET} on\n0 0 20 20 re f`, box);
  const off = flated(context, '0 0 20 20 re S', box);
  const over = flated(context, `0 g % ${SECRET} rollover\n0 0 20 20 re f`, box);
  return context.register(
    dict(context, {
      Type: 'Annot',
      Subtype: 'Widget',
      Rect: [10, 10, 30, 30],
      AS: 'On',
      AP: { N: { On: on, Off: off }, R: over },
    })
  );
}

export type PageResources = (context: PDFContext) => Record<string, unknown>;

/** A page drawing `contents` (one stream or parts) with the given resources. */
export function addPage(
  document: PDFDocument,
  contents: PDFRef | PDFRef[],
  resources: PageResources = () => ({})
): void {
  const page = document.addPage([300, 300]);
  const { context } = document;
  const held = Array.isArray(contents) ? context.obj(contents) : contents;
  page.node.set(PDFName.Contents, held);
  page.node.set(PDFName.Resources, context.register(dict(context, resources(context))));
}

/** A document the way it comes off disk: built, saved and opened again. */
export async function reopened(
  build: (document: PDFDocument) => Promise<void> | void
): Promise<PDFDocument> {
  const document = await PDFDocument.create({ updateMetadata: false });
  await build(document);
  const bytes = await document.save({ useObjectStreams: false });
  return PDFDocument.load(bytes, { updateMetadata: false });
}

export async function helvetica(document: PDFDocument): Promise<PDFRef> {
  return (await document.embedFont(StandardFonts.Helvetica)).ref;
}

/** The decoded bytes of the stream `ref` points at now. */
export function bytesAt(document: PDFDocument, ref: PDFRef): Uint8Array {
  const held = document.context.lookup(ref);
  const bytes = held instanceof PDFStream ? decodedStream(held) : null;
  if (bytes === null) throw new Error('test: no decodable stream at that reference');
  return bytes;
}

/** Every decodable stream in the document, decoded, as text. */
export function allStreamText(document: PDFDocument): string {
  const texts: string[] = [];
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    const bytes = object instanceof PDFStream ? decodedStream(object) : null;
    if (bytes !== null) texts.push(text(bytes));
  }
  return texts.join('\n');
}

/** What the lexer reads (comments skipped): kind and text or string bytes, offsets dropped. */
export function drawnTokens(bytes: Uint8Array): string[] {
  return tokenize(bytes).map((token) =>
    token.kind === 'string' ? `string:${token.bytes.join(',')}` : `${token.kind}:${token.text}`
  );
}

/** Saves and opens again, so a test reads what a viewer would. */
export async function savedAndOpened(document: PDFDocument): Promise<PDFDocument> {
  const bytes = await document.save({ useObjectStreams: false });
  return PDFDocument.load(bytes, { updateMetadata: false });
}
