/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * Documents built the way LibreOffice and FPDF build them – every page, form
 * and pattern pointing at ONE shared /Resources dictionary – with a marker in
 * a picture and in a form only the second page draws. Plus the two checks a
 * trim must pass: every name a kept page draws still resolves, and pdf.js
 * (the viewer's engine) draws the same operators as before.
 */

import { fileURLToPath } from 'node:url';
import { PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import type { PDFContext, PDFObject, PDFRef } from 'pdf-lib';
import { ownersReachedFrom, scanDocument, type Scope } from './scrub-resources-walk';

export const MARKERS = {
  keptPicture: 'ZQXKEPTPICTURE',
  gonePicture: 'ZQXGONEPICTURE',
  goneFormText: 'ZQXGONEFORMTEXT',
} as const;

export const PAGE_CONTENT = {
  one: [
    'q 14 0 0 1 10 10 cm /ImKeep Do Q /FmKeep Do',
    'BT /F1 12 Tf 10 100 Td (Ashford page one) Tj ET',
    '/GS1 gs /Pattern cs /P1 scn 50 50 20 20 re f',
  ].join('\n'),
  two: 'q 14 0 0 1 10 10 cm /ImGone Do Q /FmGone Do',
  three: [
    'q 14 0 0 1 10 10 cm /ImKeep Do Q',
    'BT /F1 12 Tf 10 100 Td (Ashford page three) Tj ET',
    '/CS1 cs 1 0 0 sc 0 0 5 5 re f',
  ].join('\n'),
} as const;

/** pdf-lib's literal dictionary type, which it does not export. */
type Literal = NonNullable<Parameters<PDFContext['stream']>[1]>;

function dict(context: PDFContext, entries: Record<string, unknown>): PDFDict {
  return context.obj(entries as Literal);
}

/** An uncompressed one-row gray picture whose sample bytes spell `marker`. */
export function grayPicture(context: PDFContext, marker: string): PDFRef {
  const entries = { Type: 'XObject', Subtype: 'Image', Width: marker.length, Height: 1 };
  const image = { ...entries, ColorSpace: 'DeviceGray', BitsPerComponent: 8 };
  return context.register(context.stream(marker, image as Literal));
}

export function formXObject(context: PDFContext, content: string, resources?: PDFObject): PDFRef {
  const entries: Record<string, unknown> = {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [0, 0, 300, 300],
  };
  if (resources !== undefined) entries.Resources = resources;
  return context.register(context.stream(content, entries as Literal));
}

/** A page drawing `content` with `resources` (or none of its own when omitted). */
export function addRawPage(document: PDFDocument, content: string, resources?: PDFObject): void {
  const page = document.addPage([300, 300]);
  const { context } = document;
  page.node.set(PDFName.Contents, context.register(context.stream(content)));
  if (resources === undefined) page.node.delete(PDFName.Resources);
  else page.node.set(PDFName.Resources, resources);
}

/** The shared dictionary every page, form and pattern of the fixture points at. */
async function sharedDictionary(document: PDFDocument): Promise<PDFRef> {
  const { context } = document;
  const font = await document.embedFont(StandardFonts.Helvetica);
  const shared = context.nextRef();
  const goneText = `BT /F1 10 Tf 10 50 Td (${MARKERS.goneFormText}) Tj ET`;
  const tiling = { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1 };
  const pattern = { ...tiling, BBox: [0, 0, 5, 5], XStep: 5, YStep: 5, Resources: shared };
  context.assign(
    shared,
    dict(context, {
      ProcSet: ['PDF', 'Text', 'ImageB'],
      Font: { F1: font.ref },
      XObject: {
        ImKeep: grayPicture(context, MARKERS.keptPicture),
        ImGone: grayPicture(context, MARKERS.gonePicture),
        FmGone: formXObject(context, goneText, shared),
        FmKeep: formXObject(context, 'BT /F1 10 Tf 10 80 Td (Ashford kept form) Tj ET', shared),
      },
      ExtGState: { GS1: { CA: 0.5, ca: 0.5 } },
      Pattern: { P1: context.register(context.stream('0 0 5 5 re f', pattern as Literal)) },
      ColorSpace: { CS1: 'DeviceRGB' },
    })
  );
  return shared;
}

/**
 * Three pages sharing one /Resources dictionary. With `inherited`, the pages
 * hold none and the page tree's root carries it instead.
 */
export async function sharedResourcesPdf(inherited = false): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const shared = await sharedDictionary(document);
  for (const content of [PAGE_CONTENT.one, PAGE_CONTENT.two, PAGE_CONTENT.three]) {
    addRawPage(document, content, inherited ? undefined : shared);
  }
  if (inherited) document.catalog.Pages().set(PDFName.Resources, shared);
  return document.save({ useObjectStreams: false });
}

/** A one-page document drawing `content` with a resource dictionary built from `entries`. */
export async function onePagePdf(
  content: string | Uint8Array,
  entries: (context: PDFContext) => Record<string, unknown>,
  streamDict: Record<string, unknown> = {}
): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const { context } = document;
  const page = document.addPage([300, 300]);
  page.node.set(PDFName.Contents, context.register(context.stream(content, streamDict as Literal)));
  page.node.set(PDFName.Resources, context.register(dict(context, entries(context))));
  return document.save({ useObjectStreams: false });
}

/** Colour space families an instruction can name without any resource behind it. */
const FAMILIES = new Set(['Pattern', 'DeviceGray', 'DeviceRGB', 'DeviceCMYK']);

function unresolved(context: PDFContext, scope: Scope): string[] {
  const missing: string[] = [];
  for (const [category, names] of scope.used) {
    if (category === 'Properties') continue;
    const held = context.lookup(scope.resources.get(PDFName.of(category)));
    const keys = held instanceof PDFDict ? held.keys().map((key) => key.decodeText()) : [];
    const absent = [...names].filter((name) => !keys.includes(name));
    const real = absent.filter((name) => category !== 'ColorSpace' || !FAMILIES.has(name));
    missing.push(...real.map((name) => `${category}/${name}`));
  }
  return missing;
}

/** "page 1: XObject/Im0" for every name a page (or what it draws) uses that does not resolve. */
export function missingNames(document: PDFDocument): string[] {
  const missing: string[] = [];
  for (const { page, readable, scope } of scanDocument(document).pages) {
    if (!readable) throw new Error(`test: page ${page} could not be read`);
    if (scope === undefined) continue;
    const scopes = [scope, ...[...ownersReachedFrom(scope)].map((owner) => owner.scope)];
    for (const each of scopes) {
      missing.push(...unresolved(document.context, each).map((name) => `page ${page}: ${name}`));
    }
  }
  return missing;
}

interface PdfJsModule {
  OPS: Record<string, number>;
  getDocument(parameters: {
    data: Uint8Array;
    standardFontDataUrl: string;
    isEvalSupported: boolean;
  }): {
    promise: Promise<{
      numPages: number;
      getPage(page: number): Promise<{ getOperatorList(): Promise<{ fnArray: number[] }> }>;
    }>;
    destroy(): Promise<void>;
  };
}

const STANDARD_FONTS = fileURLToPath(
  new URL('../../node_modules/pdfjs-dist/standard_fonts/', import.meta.url)
);

/** The operators pdf.js draws for every page, by name and in order: what the viewer shows. */
export async function drawnOperators(bytes: Uint8Array): Promise<string[][]> {
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsModule;
  const names = new Map(Object.entries(pdfjs.OPS).map(([name, code]) => [code, name]));
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl: STANDARD_FONTS,
    isEvalSupported: false,
  });
  try {
    const document = await task.promise;
    const pages: string[][] = [];
    for (let page = 1; page <= document.numPages; page += 1) {
      const { fnArray } = await (await document.getPage(page)).getOperatorList();
      pages.push(fnArray.map((code) => names.get(code) ?? String(code)));
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
