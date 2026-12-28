/**
 * Files with a past: an earlier saved revision still physically in the file,
 * and objects nothing references any more. Built by hand because pdf-lib never
 * writes either — which is exactly why the tests need them.
 */

import { PDFDocument, PDFHexString, PDFName, StandardFonts } from 'pdf-lib';

/** A one-page document written with a classic xref table, so a revision can be appended. */
export async function plainDocument(
  build?: (document: PDFDocument) => void | Promise<void>,
  /** False when the fixture holds a field pdf-lib itself cannot draw. */
  updateFieldAppearances = true
): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  document.addPage([300, 300]).drawText('Ordinary page text', { x: 20, y: 200, size: 12, font });
  await build?.(document);
  return document.save({ useObjectStreams: false, updateFieldAppearances });
}

interface Appended {
  number: number;
  body: string;
}

function trailerFacts(raw: string): { root: string; size: number; startxref: number } {
  const root = /\/Root\s+(\d+\s+\d+\s+R)/.exec(raw.slice(raw.lastIndexOf('trailer')))?.[1];
  const size = Number(/\/Size\s+(\d+)/.exec(raw.slice(raw.lastIndexOf('trailer')))?.[1]);
  const startxref = Number(/startxref\s+(\d+)/.exec(raw.slice(raw.lastIndexOf('startxref')))?.[1]);
  if (root === undefined || !Number.isFinite(size) || !Number.isFinite(startxref)) {
    throw new Error('test fixture: could not read the trailer to append a revision');
  }
  return { root, size, startxref };
}

/**
 * Appends a real incremental update: new or replacement objects, a cross-
 * reference section for them, and a trailer whose /Prev points back at the
 * previous one. Earlier versions of replaced objects stay in the file.
 */
export function appendRevision(
  bytes: Uint8Array,
  objects: readonly Appended[],
  trailerExtra = ''
): Uint8Array {
  const raw = Buffer.from(bytes).toString('latin1');
  const facts = trailerFacts(raw);
  let body = '\n';
  const offsets = new Map<number, number>();
  for (const object of objects) {
    offsets.set(object.number, bytes.length + Buffer.byteLength(body, 'latin1'));
    body += `${object.number} 0 obj\n${object.body}\nendobj\n`;
  }
  const xrefAt = bytes.length + Buffer.byteLength(body, 'latin1');
  const rows = objects
    .map(
      (object) =>
        `${object.number} 1\n${String(offsets.get(object.number)).padStart(10, '0')} 00000 n \n`
    )
    .join('');
  const size = Math.max(facts.size, ...objects.map((object) => object.number + 1));
  body +=
    `xref\n0 1\n0000000000 65535 f \n${rows}trailer\n` +
    `<< /Size ${size} /Root ${facts.root} /Prev ${facts.startxref} ${trailerExtra}>>\n` +
    `startxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.concat([Buffer.from(bytes), Buffer.from(body, 'latin1')]);
}

/**
 * Revision 1 has the marker in the document properties; revision 2 replaces
 * them with clean ones. Every reader shows revision 2 — the marker is history.
 */
export async function markerInEarlierRevision(marker: string): Promise<Uint8Array> {
  const first = await plainDocument((document) => document.setAuthor(marker));
  const size = trailerFacts(Buffer.from(first).toString('latin1')).size;
  return appendRevision(
    first,
    [{ number: size, body: '<< /Author (Someone else) >>' }],
    `/Info ${size} 0 R `
  );
}

/** A marker in an object nothing references — written out by a plain pdf-lib save. */
export async function markerInOrphan(marker: string): Promise<Uint8Array> {
  return plainDocument((document) => {
    document.context.register(
      document.context.obj({ Orphan: PDFHexString.fromText(marker), Type: PDFName.of('Note') })
    );
  });
}

/**
 * Any document given a past: the marker in an orphaned object AND in the
 * document properties of an earlier revision that a later one replaced.
 */
export async function withHistory(bytes: Uint8Array, marker: string): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  document.context.register(document.context.obj({ Orphan: PDFHexString.fromText(marker) }));
  document.setAuthor(marker);
  const first = await document.save({ useObjectStreams: false });
  const size = trailerFacts(Buffer.from(first).toString('latin1')).size;
  return appendRevision(
    first,
    [{ number: size, body: '<< /Author (Someone else) >>' }],
    `/Info ${size} 0 R `
  );
}
