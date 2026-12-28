/// <reference types="node" />
/**
 * TEST SUPPORT ONLY. Small PDFs written operator by operator, for the cases a
 * producer will not make on demand: text inside a form XObject, Type 3 fonts
 * with and without a way back to letters, hidden text, a term cut by a column
 * or a page. Fictional text only.
 *
 * Every page has Helvetica as /F1. Type 3 fonts are added by name; their
 * glyphs are plain boxes, 600 units wide, one per character code from 65 on.
 */

import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import type { PDFRef } from 'pdf-lib';
import type { DocumentText } from './document-text';
import { searchTextOf } from './page-search-text';
import { unmappedPageText } from './page-text-map';
import { readPictureShare } from './picture-share';
import { readPageTextMap } from './read-page-text';
import type { GlyphSourcePage } from './read-page-text';
import { openBytes, pdfjs } from '../layout/node-pipeline.testkit';

export interface Type3Spec {
  /** One glyph name per character code, starting at code 65 ("A"). */
  glyphNames: readonly string[];
  /** What each code means, when the font says so (a /ToUnicode map). */
  toUnicode?: readonly string[];
}

export interface FixturePage {
  /** The content stream. /F1 is Helvetica; /Fm1 the form; /Im1 a grey picture. */
  content: string;
  /** Content of the form XObject /Fm1, when the page uses one. */
  form?: string;
  type3?: Record<string, Type3Spec>;
  picture?: boolean;
}

function hex4(text: string): string {
  return [...text].map((char) => (char.codePointAt(0) ?? 0).toString(16).padStart(4, '0')).join('');
}

function toUnicodeMap(meanings: readonly string[]): string {
  const lines = meanings.map(
    (meaning, index) => `<${(65 + index).toString(16)}> <${hex4(meaning)}>`
  );
  return [
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
    '/CMapName /Fixture def /CMapType 2 def',
    '1 begincodespacerange <00> <FF> endcodespacerange',
    `${lines.length} beginbfchar`,
    ...lines,
    'endbfchar endcmap CMapName currentdict /CMap defineresource pop end end',
  ].join('\n');
}

function type3Font(document: PDFDocument, spec: Type3Spec): PDFRef {
  const { context } = document;
  const procs: Record<string, PDFRef> = {};
  spec.glyphNames.forEach((name, index) => {
    procs[name] = context.register(
      context.flateStream(`600 0 d0 ${40 + index * 15} 0 ${460 - index * 15} 700 re f`)
    );
  });
  return context.register(
    context.obj({
      Type: 'Font',
      Subtype: 'Type3',
      FontBBox: [0, -200, 600, 800],
      FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      CharProcs: procs,
      Encoding: {
        Type: 'Encoding',
        Differences: [65, ...spec.glyphNames.map((name) => PDFName.of(name))],
      },
      FirstChar: 65,
      LastChar: 64 + spec.glyphNames.length,
      Widths: spec.glyphNames.map(() => 600),
      ...(spec.toUnicode === undefined
        ? {}
        : { ToUnicode: context.register(context.flateStream(toUnicodeMap(spec.toUnicode))) }),
    })
  );
}

/** A 2 x 2 mid-grey picture: enough to cover text without being mistaken for paper. */
function greyPicture(document: PDFDocument): PDFRef {
  return document.context.register(
    document.context.stream(new Uint8Array([120, 120, 120, 120]), {
      Type: 'XObject',
      Subtype: 'Image',
      Width: 2,
      Height: 2,
      ColorSpace: 'DeviceGray',
      BitsPerComponent: 8,
    })
  );
}

export async function fixturePdf(pages: readonly FixturePage[]): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const helvetica = await document.embedFont(StandardFonts.Helvetica);
  const { context } = document;
  for (const spec of pages) {
    const page = document.addPage([612, 792]);
    const fonts: Record<string, PDFRef> = { F1: helvetica.ref };
    for (const [name, font] of Object.entries(spec.type3 ?? {})) {
      fonts[name] = type3Font(document, font);
    }
    const xobjects: Record<string, PDFRef> = {};
    if (spec.form !== undefined) {
      xobjects['Fm1'] = context.register(
        context.flateStream(spec.form, {
          Type: 'XObject',
          Subtype: 'Form',
          BBox: [0, 0, 612, 792],
          Resources: { Font: { F1: helvetica.ref } },
        })
      );
    }
    if (spec.picture === true) xobjects['Im1'] = greyPicture(document);
    page.node.set(PDFName.of('Resources'), context.obj({ Font: fonts, XObject: xobjects }));
    page.node.set(PDFName.of('Contents'), context.register(context.flateStream(spec.content)));
  }
  return document.save();
}

/** One line of Helvetica at 12 points. */
export function line(x: number, y: number, text: string): string {
  return `BT /F1 12 Tf ${x} ${y} Td (${text}) Tj ET\n`;
}

export interface OpenFixture {
  text: DocumentText;
  close(): Promise<void>;
}

/** The app's text service over a fixture, on pdfjs' Node build. */
export async function openFixture(bytes: Uint8Array): Promise<OpenFixture> {
  const { OPS } = await pdfjs();
  const document = await openBytes(bytes);
  const page = (number: number): Promise<GlyphSourcePage> =>
    document.getPage(number) as Promise<GlyphSourcePage>;
  const items = async (number: number): Promise<readonly unknown[]> =>
    (await (await page(number)).getTextContent()).items;
  const plain = async (number: number) => unmappedPageText(await items(number));
  const map = async (number: number) =>
    readPageTextMap(await page(number), OPS, await items(number));
  return {
    text: {
      pageCount: document.numPages,
      items,
      plain,
      searchText: async (number) => searchTextOf(await plain(number)),
      map,
      fullSearchText: async (number) => searchTextOf(await map(number)),
      pictureShare: async (number) => readPictureShare(await page(number), OPS),
    },
    close: () => document.loadingTask.destroy(),
  };
}
