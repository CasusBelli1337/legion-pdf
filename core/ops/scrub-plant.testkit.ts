/**
 * One hiding place per entry: each plants a marker string in a single carrier
 * a PDF can hide text in. The scrub tests run every entry through "Remove
 * hidden information" and then search the RAW output for the marker.
 */

import { PDFDict, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFPage, PDFRef } from 'pdf-lib';

export interface Carrier {
  name: string;
  plant(document: PDFDocument, page: PDFPage, marker: string): void | Promise<void>;
}

/** The raw UTF-16BE literal Acrobat writes: (FE FF 00 4D 00 41 ...). */
export function utf16Literal(value: string): PDFString {
  const bytes = Buffer.from(value, 'utf16le').swap16();
  return PDFString.of(`þÿ${bytes.toString('latin1')}`);
}

function xmp(marker: string): string {
  return `<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><dc:creator>${marker}</dc:creator></x:xmpmeta>`;
}

function stream(document: PDFDocument, data: string, dict: Record<string, unknown>): PDFRef {
  return document.context.register(document.context.stream(data, dict as never));
}

function annotate(document: PDFDocument, page: PDFPage, dict: Record<string, unknown>): PDFRef {
  const ref = document.context.register(
    document.context.obj({ Type: 'Annot', Rect: [10, 10, 40, 40], ...dict } as never)
  );
  page.node.addAnnot(ref);
  return ref;
}

function minimalJpeg(segment: number, payload: string): string {
  const body = Buffer.from(payload, 'latin1');
  const length = body.length + 2;
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, segment, length >> 8, length & 0xff]),
    body,
    Buffer.from([0xff, 0xda, 0x00, 0x02, 0x00, 0xff, 0xd9]),
  ]).toString('latin1');
}

function jpegImage(document: PDFDocument, page: PDFPage, segment: number, payload: string): void {
  const image = stream(document, minimalJpeg(segment, payload), {
    Type: 'XObject',
    Subtype: 'Image',
    Width: 1,
    Height: 1,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 8,
    Filter: 'DCTDecode',
  });
  page.node.setXObject(PDFName.of('Pic'), image);
}

const METADATA_CARRIERS: Carrier[] = [
  { name: 'document properties (Info)', plant: (d, _p, m) => d.setAuthor(m) },
  {
    name: 'custom Info field',
    plant: (d, _p, m) => {
      d.setTitle('x');
      d.context
        .lookupMaybe(d.context.trailerInfo.Info, PDFDict)
        ?.set(PDFName.of('Matter'), PDFHexString.fromText(m));
    },
  },
  {
    name: 'document XMP',
    plant: (d, _p, m) => d.catalog.set(PDFName.of('Metadata'), stream(d, xmp(m), {})),
  },
  {
    name: 'page XMP',
    plant: (d, p, m) => p.node.set(PDFName.of('Metadata'), stream(d, xmp(m), {})),
  },
  {
    name: 'picture XMP',
    plant: (d, p, m) => {
      const image = stream(d, '\u0000', {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 1,
        Height: 1,
        ColorSpace: 'DeviceGray',
        BitsPerComponent: 8,
        Metadata: stream(d, xmp(m), {}),
      });
      p.node.setXObject(PDFName.of('Im'), image);
    },
  },
  {
    name: 'PieceInfo (Word, Illustrator private data)',
    plant: (d, p, m) => {
      d.catalog.set(PDFName.of('PieceInfo'), d.context.obj({ Word: { Private: PDFString.of(m) } }));
      p.node.set(PDFName.of('PieceInfo'), d.context.obj({ Word: { Private: PDFString.of(m) } }));
    },
  },
  {
    name: 'page LastModified',
    plant: (_d, p, m) => p.node.set(PDFName.of('LastModified'), PDFString.of(`D:2026${m}`)),
  },
  {
    name: 'page thumbnail',
    plant: (d, p, m) => p.node.set(PDFName.of('Thumb'), stream(d, m, { Width: 1, Height: 1 })),
  },
  {
    name: 'web capture information',
    plant: (d, p, m) => {
      d.catalog.set(PDFName.of('SpiderInfo'), d.context.obj({ V: 1, Source: PDFString.of(m) }));
      p.node.set(PDFName.of('ID'), PDFString.of(m));
    },
  },
  { name: 'JPEG EXIF', plant: (d, p, m) => jpegImage(d, p, 0xe1, `Exif\u0000\u0000${m}`) },
  { name: 'JPEG comment', plant: (d, p, m) => jpegImage(d, p, 0xfe, m) },
];

const ACTION_CARRIERS: Carrier[] = [
  { name: 'document JavaScript', plant: (d, _p, m) => d.addJavaScript('init', `var x="${m}";`) },
  {
    name: 'open action',
    plant: (d, _p, m) =>
      d.catalog.set(
        PDFName.of('OpenAction'),
        d.context.obj({ S: 'JavaScript', JS: PDFString.of(m) })
      ),
  },
  {
    name: 'page action',
    plant: (d, p, m) =>
      p.node.set(PDFName.of('AA'), d.context.obj({ O: { S: 'JavaScript', JS: PDFString.of(m) } })),
  },
  {
    name: 'link that runs a script',
    plant: (d, p, m) =>
      void annotate(d, p, { Subtype: 'Link', A: { S: 'JavaScript', JS: PDFString.of(m) } }),
  },
  {
    name: 'link that launches a file',
    plant: (d, p, m) =>
      void annotate(d, p, { Subtype: 'Link', A: { S: 'Launch', F: PDFString.of(m) } }),
  },
];

export const REMOVED_CARRIERS: Carrier[] = [...METADATA_CARRIERS, ...ACTION_CARRIERS];
export { annotate, stream, xmp };
