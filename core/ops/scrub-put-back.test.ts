/**
 * "Put back exactly": when the drawn proof does not bear a removal out, the
 * page is restored to the very objects it had – its drawing instructions, its
 * resources (a removed picture's entry included) and its comments – so the
 * file that is saved is, object for object and byte for byte, the file that
 * was opened.
 */

import { describe, expect, it } from 'vitest';
import {
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib';
import { loadPdf } from './pdf-io';
import { RenderBook } from './scrub-render-book';
import type { RenderPort } from './scrub-render-port';
import { nodeRenderPort } from './scrub-render.testkit';
import { removeHiddenTextProved, scanHiddenText, type HiddenCheck } from './scrub-text';
import { rawPage, textAt, type RawKit } from './scrub-text-raw.testkit';

const TICKS = { hiddenText: true, outsidePage: true, ocrText: false };

/** Draws truthfully for the look and lies at proof size: every "after" gains a dot. */
function lyingAtProof(): RenderPort {
  return {
    open: async (bytes) => {
      const file = await nodeRenderPort.open(bytes);
      return {
        close: () => file.close(),
        picture: async (page, dpi, annotations, layers) => {
          const picture = await file.picture(page, dpi, annotations, layers);
          if (dpi >= 300 && page % 2 === 1) picture.samples.fill(0, 0, 200);
          return picture;
        },
      };
    },
  };
}

function picture(kit: RawKit): void {
  const image = kit.stream('ZQXPICTUREBYTES', {
    Type: 'XObject',
    Subtype: 'Image',
    Width: 15,
    Height: 1,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 8,
  });
  kit.resource('XObject', 'Off', image);
  const note = kit.context.obj({
    Type: 'Annot',
    Subtype: 'Square',
    Rect: [100, 100, 200, 150],
    C: [1, 0, 0],
  });
  kit.page.node.addAnnot(kit.context.register(note));
}

/** Hidden text and a picture placed off the page: both would go, and the picture's resource with it. */
const CONTENT = [textAt('ZQXWHITEASHFORD', { pre: '1 g' }), 'q 40 0 0 4 -900 -900 cm /Off Do Q'];

function serialised(object: PDFObject): string {
  const body =
    object instanceof PDFRawStream ? Buffer.from(object.contents).toString('latin1') : '';
  return `${object instanceof PDFStream ? object.dict.toString() : object.toString()}${body}`;
}

/** Every object of the file by its number: the object itself, and what it would be written as. */
function objectsOf(document: PDFDocument): Map<string, { object: PDFObject; text: string }> {
  return new Map(
    document.context
      .enumerateIndirectObjects()
      .map(([ref, object]) => [ref.tag, { object, text: serialised(object) }])
  );
}

function pageRefs(document: PDFDocument): string[] {
  const { node } = document.getPage(0);
  const found: string[] = [];
  const walk = (value: PDFObject | undefined, depth: number): void => {
    if (value === undefined || depth > 4) return;
    if (value instanceof PDFRef) {
      found.push(value.tag);
      return walk(document.context.lookup(value), depth + 1);
    }
    const children =
      'asArray' in value && typeof value.asArray === 'function'
        ? (value.asArray as () => PDFObject[])()
        : 'values' in value && typeof value.values === 'function'
          ? (value.values as () => PDFObject[])()
          : [];
    for (const child of children) walk(child, depth + 1);
  };
  for (const key of ['Contents', 'Resources', 'Annots']) walk(node.get(PDFName.of(key)), 0);
  return found;
}

describe('a page the drawn proof puts back', () => {
  it('holds the very same objects, byte for byte: content, resources and comments', async () => {
    const document = await loadPdf(await rawPage(CONTENT, picture));
    const before = objectsOf(document);
    const refsBefore = pageRefs(document);
    expect(refsBefore.length).toBeGreaterThanOrEqual(4);
    const check: HiddenCheck = { book: new RenderBook(), run: { port: lyingAtProof() } };
    const scan = await scanHiddenText(document, check);
    expect(scan.hiddenText.count + scan.outsidePage.count).toBe(2);

    const outcome = await removeHiddenTextProved(document, TICKS, check);

    expect(outcome).toMatchObject({ putBack: [1], changed: [] });
    expect(outcome.removed).toEqual({ hiddenText: 0, outsidePage: 0, ocrText: 0 });
    expect(pageRefs(document)).toEqual(refsBefore);
    const after = objectsOf(document);
    expect([...after.keys()]).toEqual([...before.keys()]);
    for (const [tag, was] of before) {
      expect(after.get(tag)?.text, `object ${tag}`).toBe(was.text);
      // The page's own objects are not copies that happen to match: they are the originals.
      if (refsBefore.includes(tag))
        expect(after.get(tag)?.object, `object ${tag}`).toBe(was.object);
    }
    const resources = document.getPage(0).node.Resources();
    expect(resources?.lookup(PDFName.of('XObject'))?.toString()).toContain('/Off');
  });
});
