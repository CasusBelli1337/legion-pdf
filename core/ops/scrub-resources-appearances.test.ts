import { PDFDict, PDFDocument, PDFName, PDFStream } from 'pdf-lib';
import { expect, it } from 'vitest';
import { deletePages } from './delete-pages';
import { forensicHits } from './scrub-forensics.testkit';
import { formXObject, MARKERS, sharedResourcesPdf } from './scrub-resources.testkit';

it.each(['I', 'RI', 'IX'])(
  'a button’s /MK /%s keeps only the resources its icon draws',
  async (kind) => {
    const doc = await PDFDocument.load(await sharedResourcesPdf());
    const { context } = doc;
    const page = doc.getPage(0).node;
    const icon = formXObject(context, '/ImKeep Do', page.get(PDFName.Resources));
    const widget = context.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      FT: 'Btn',
      Ff: 65536,
      Rect: [0, 0, 50, 50],
      MK: context.register(context.obj({ [kind]: icon })),
    });
    page.addAnnot(context.register(widget));
    const source = await doc.save();
    expect(forensicHits(source, MARKERS.goneFormText)).toBeGreaterThan(0);
    const { bytes } = await deletePages(source, { pages: [2] });
    expect(forensicHits(bytes, MARKERS.gonePicture)).toBe(0);
    expect(forensicHits(bytes, MARKERS.goneFormText)).toBe(0);
    const output = await PDFDocument.load(bytes);
    const mk = output
      .getPage(0)
      .node.Annots()
      ?.lookup(0, PDFDict)
      .lookup(PDFName.of('MK'), PDFDict);
    const iconResources = mk
      ?.lookup(PDFName.of(kind), PDFStream)
      .dict.lookup(PDFName.Resources, PDFDict);
    const images = iconResources?.lookup(PDFName.of('XObject'), PDFDict);
    expect(images?.keys()).toEqual([PDFName.of('ImKeep')]);
    expect(forensicHits(bytes, MARKERS.keptPicture)).toBeGreaterThan(0);
  }
);
