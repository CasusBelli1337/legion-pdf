/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * One-page documents written operator by operator, for the ways of hiding
 * content that no drawing helper will produce: a clip that shuts text out, a
 * box painted over it, ink in the colour of the page, a picture masked to
 * nothing. Each page is US Letter with Helvetica as `/F1`, and ends with a
 * black marker that every reader can see, in a stream of its own.
 */

import { PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import type { PDFContext, PDFObject, PDFPage, PDFRef } from 'pdf-lib';

/** Drawn last on every page, in black, near the top where no fixture paints. */
export const KEPT = 'ZQXKEPTPERRINVALE';
const KEPT_LINE = `q 0 g BT /F1 9 Tf 72 740 Td (${KEPT}) Tj ET Q`;

export interface RawKit {
  document: PDFDocument;
  context: PDFContext;
  page: PDFPage;
  resources: PDFDict;
  /** Adds `/Kind << /Name value >>` to the page's resources. */
  resource(kind: string, name: string, value: PDFObject): void;
  /** A registered stream with the given dictionary entries, stored as written. */
  stream(bytes: Uint8Array | string, entries: StreamEntries): PDFRef;
}

/** The dictionary entries pdf-lib accepts when it makes a stream. */
export type StreamEntries = NonNullable<Parameters<PDFContext['stream']>[1]>;

type Content = string | Uint8Array;

function bytesOf(content: Content): Uint8Array {
  return typeof content === 'string' ? Uint8Array.from(Buffer.from(content, 'latin1')) : content;
}

function kitFor(document: PDFDocument, page: PDFPage, resources: PDFDict): RawKit {
  const { context } = document;
  return {
    document,
    context,
    page,
    resources,
    resource: (kind, name, value) => {
      const key = PDFName.of(kind);
      const held = resources.lookup(key);
      const dict = held instanceof PDFDict ? held : context.obj({});
      dict.set(PDFName.of(name), value);
      resources.set(key, dict);
    },
    stream: (bytes, entries) => context.register(context.stream(bytesOf(bytes), entries)),
  };
}

/**
 * A page whose drawing is `content` (several entries become several content
 * streams, in order), then the kept marker. `setup` adds resources or page
 * entries before the file is saved.
 */
export async function rawPage(
  content: Content | readonly Content[],
  setup?: (kit: RawKit) => void
): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage([612, 792]);
  const { context } = document;
  const resources = context.obj({ Font: { F1: font.ref } });
  page.node.set(PDFName.Resources, resources);
  const streams = [...(Array.isArray(content) ? content : [content]), KEPT_LINE] as Content[];
  page.node.set(
    PDFName.Contents,
    context.obj(streams.map((stream) => context.register(context.stream(bytesOf(stream)))))
  );
  setup?.(kitFor(document, page, resources));
  return document.save();
}

export interface TextAt {
  x?: number;
  y?: number;
  size?: number;
  /** Operators written just before `BT` (a colour, a render mode). */
  pre?: string;
}

/** `BT /F1 size Tf x y Td (text) Tj ET`, at 72,600 in 12pt unless told otherwise. */
export function textAt(text: string, at: TextAt = {}): string {
  const { x = 72, y = 600, size = 12, pre = '' } = at;
  return `${pre} BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET`;
}
