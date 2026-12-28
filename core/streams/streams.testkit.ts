/**
 * Documents with one stream that unpacks to a chosen size: on a page (read by
 * the engine's own decoders) or as an object stream (read by pdf-lib while it
 * loads). Compressed blanks shrink about a thousandfold, so a test can unpack
 * past a small stand-in limit without ever building anything large.
 */

import { deflateSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';

const DRAWING = '0 0 m 72 72 l S\n';

/** One page whose single content stream unpacks to `unpackedBytes`. */
export async function pageUnpackingTo(unpackedBytes: number): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const page = document.addPage([612, 792]);
  const padding = Buffer.alloc(Math.max(0, unpackedBytes - DRAWING.length), 0x20);
  const packed = deflateSync(Buffer.concat([Buffer.from(DRAWING, 'latin1'), padding]));
  const content = PDFRawStream.of(document.context.obj({ Filter: 'FlateDecode' }), packed);
  page.node.set(PDFName.Contents, document.context.register(content));
  return document.save({ useObjectStreams: false });
}

/** Raw PDF text from numbered objects, with a cross-reference table that finds them. */
function rawPdf(objects: ReadonlyArray<readonly [number, Buffer]>, root: number): Uint8Array {
  const parts: Buffer[] = [Buffer.from('%PDF-1.7\n', 'latin1')];
  const offsets = new Map<number, number>();
  let length = parts[0]?.length ?? 0;
  for (const [number, body] of objects) {
    const object = Buffer.concat([
      Buffer.from(`${number} 0 obj\n`, 'latin1'),
      body,
      Buffer.from('\nendobj\n', 'latin1'),
    ]);
    offsets.set(number, length);
    parts.push(object);
    length += object.length;
  }
  const size = Math.max(...offsets.keys()) + 1;
  const rows = Array.from({ length: size }, (_unused, number) => {
    const offset = offsets.get(number);
    return offset === undefined
      ? '0000000000 65535 f '
      : `${String(offset).padStart(10, '0')} 00000 n `;
  });
  const tail = ['xref', `0 ${size}`, ...rows, 'trailer', `<< /Size ${size} /Root ${root} 0 R >>`];
  parts.push(Buffer.from(`${tail.join('\n')}\nstartxref\n${length}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(parts);
}

/** One page whose font lives in an object stream that unpacks to about `unpackedBytes`. */
export function objectStreamUnpackingTo(unpackedBytes: number): Uint8Array {
  const header = '3 0 ';
  const font = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\n';
  const padding = Buffer.alloc(Math.max(0, unpackedBytes - header.length - font.length), 0x20);
  const packed = deflateSync(Buffer.concat([Buffer.from(`${header}${font}`, 'latin1'), padding]));
  const text = (body: string): Buffer => Buffer.from(body, 'latin1');
  const objectStream = Buffer.concat([
    text(
      `<< /Type /ObjStm /N 1 /First ${header.length} /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`
    ),
    packed,
    text('\nendstream'),
  ]);
  return rawPdf(
    [
      [1, text('<< /Type /Catalog /Pages 2 0 R >>')],
      [2, text('<< /Type /Pages /Count 1 /Kids [4 0 R] >>')],
      [
        4,
        text(
          '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> >>'
        ),
      ],
      [6, objectStream],
    ],
    1
  );
}
