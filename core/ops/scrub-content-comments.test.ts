import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName, PDFStream } from 'pdf-lib';
import type { PDFRef, PDFNumber } from 'pdf-lib';
import { dropImageAlternates, stripContentComments } from './scrub-content-comments';
import {
  SECRET,
  addPage,
  allStreamText,
  bytesAt,
  dict,
  drawnTokens,
  flated,
  form,
  helvetica,
  latin1,
  reopened,
  savedAndOpened,
  stream,
  text,
  type3Font,
  widget,
} from './scrub-content-comments.testkit';

const VISIBLE = 'BT /F1 12 Tf 72 600 Td (An ordinary visible line) Tj ET';

describe('stripContentComments – notes hidden in drawing instructions', () => {
  it('cuts a page comment and draws exactly the same tokens', async () => {
    let ref: PDFRef | undefined;
    const document = await reopened(async (built) => {
      const font = await helvetica(built);
      ref = flated(built.context, `% ${SECRET} note to self: do not produce\n${VISIBLE}`);
      addPage(built, ref, () => ({ Font: { F1: font } }));
    });
    if (ref === undefined) throw new Error('test: no page');
    const before = bytesAt(document, ref);
    expect(stripContentComments(document)).toEqual({
      streamsRewritten: 1,
      commentsRemoved: 1,
      couldNotCheckPages: [],
    });
    const after = await savedAndOpened(document);
    const bytes = bytesAt(after, ref);
    expect(text(bytes)).toBe(`\n${VISIBLE}`);
    expect(drawnTokens(bytes)).toEqual(drawnTokens(before));
    expect(allStreamText(after)).not.toContain(SECRET);
  });

  it('reaches a form inside a form, a tiling pattern and a soft mask group', async () => {
    const document = await reopened((built) => {
      const { context } = built;
      const inner = form(context, `0 g % ${SECRET} inner\n0 0 5 5 re f`);
      const outer = form(
        context,
        `/Inner Do % ${SECRET} outer`,
        dict(context, { XObject: { Inner: inner } })
      );
      const tile = {
        Type: 'Pattern',
        PatternType: 1,
        PaintType: 1,
        TilingType: 1,
        BBox: [0, 0, 5, 5],
      };
      const pattern = flated(context, `0 0 5 5 re f % ${SECRET} tile`, {
        ...tile,
        XStep: 5,
        YStep: 5,
        Resources: {},
      });
      const group = form(context, `% ${SECRET} mask\n1 g 0 0 9 9 re f`);
      addPage(built, stream(context, '/Outer Do'), (each) => ({
        XObject: { Outer: outer },
        Pattern: { P1: pattern },
        ExtGState: { GS1: dict(each, { SMask: { S: 'Luminosity', G: group } }) },
      }));
    });
    expect(stripContentComments(document)).toEqual({
      streamsRewritten: 4,
      commentsRemoved: 4,
      couldNotCheckPages: [],
    });
    expect(allStreamText(await savedAndOpened(document))).not.toContain(SECRET);
  });

  it('cuts the note from a Type 3 glyph nothing draws', async () => {
    const document = await reopened((built) => {
      const font = type3Font(built.context);
      addPage(built, stream(built.context, 'BT /T3 12 Tf 72 600 Td (a) Tj ET'), () => ({
        Font: { T3: font },
      }));
    });
    expect(stripContentComments(document).commentsRemoved).toBe(1);
    const after = await savedAndOpened(document);
    expect(allStreamText(after)).not.toContain(SECRET);
    expect(allStreamText(after)).toContain('500 0 0 0 500 700 d1 \n0 0 1 1 re f');
  });

  it('cuts notes from appearance streams, one per state and a rollover', async () => {
    const document = await reopened((built) => {
      addPage(built, stream(built.context, '0 g'));
      built.getPage(0).node.set(PDFName.Annots, built.context.obj([widget(built.context)]));
    });
    expect(stripContentComments(document)).toMatchObject({
      streamsRewritten: 2,
      commentsRemoved: 2,
    });
    expect(allStreamText(await savedAndOpened(document))).not.toContain(SECRET);
  });

  it('keeps every other dictionary entry, re-encodes with Flate and states the right length', async () => {
    const refs: PDFRef[] = [];
    const document = await reopened((built) => {
      const fm = form(built.context, `% ${SECRET}\n0 0 5 5 re f`);
      const parms = { DecodeParms: { Columns: 1 }, DL: 99 };
      const raw = stream(built.context, `% ${SECRET}\n0 g`, { ...parms, Ashford: 'kept' });
      addPage(built, raw, () => ({ XObject: { Fm: fm } }));
      refs.push(fm, raw);
    });
    const [fm, raw] = refs;
    if (fm === undefined || raw === undefined) throw new Error('test: no page');
    stripContentComments(document);
    // Checked before saving: the save path would set /Length itself and hide a wrong one.
    const held = document.context.lookup(fm);
    if (!(held instanceof PDFStream)) throw new Error('test: form gone');
    expect(held.dict.get(PDFName.of('Filter'))).toBe(PDFName.of('FlateDecode'));
    expect(held.dict.get(PDFName.of('AshfordNote'))).toBe(PDFName.of('kept'));
    expect(held.dict.lookup(PDFName.of('Matrix'))?.toString()).toBe('[ 1 0 0 1 5 5 ]');
    expect((held.dict.get(PDFName.Length) as PDFNumber).asNumber()).toBe(held.getContentsSize());
    const page = document.context.lookup(raw) as PDFStream;
    expect(page.dict.has(PDFName.of('DecodeParms'))).toBe(false);
    expect(page.dict.has(PDFName.of('DL'))).toBe(false);
    expect(page.dict.get(PDFName.of('Ashford'))).toBe(PDFName.of('kept'));
    const after = await savedAndOpened(document);
    expect(text(bytesAt(after, fm))).toBe('\n0 0 5 5 re f');
    expect(text(bytesAt(after, raw))).toBe('\n0 g');
  });

  it('leaves `%` in strings, hex strings and picture data byte-identical', async () => {
    const tricky = [
      'BT /F1 12 Tf 72 600 Td (Perrin Vale 100% (nested (deep %) %) \\) %) Tj ET',
      'BT <41 25 % 42> Tj ET',
      'q 4 0 0 1 9 9 cm BI /W 4 /H 1 /CS /G /BPC 8 ID %%%%\nEI Q',
    ].join('\n');
    let plain: PDFRef | undefined;
    let mixed: PDFRef | undefined;
    const document = await reopened(async (built) => {
      const font = await helvetica(built);
      plain = flated(built.context, tricky);
      mixed = flated(built.context, `${tricky}\n% ${SECRET}`);
      addPage(built, [plain, mixed], () => ({ Font: { F1: font } }));
    });
    if (plain === undefined || mixed === undefined) throw new Error('test: no page');
    const untouched = document.context.lookup(plain);
    expect(stripContentComments(document)).toMatchObject({
      streamsRewritten: 1,
      commentsRemoved: 1,
    });
    expect(document.context.lookup(plain)).toBe(untouched);
    expect(text(bytesAt(document, mixed))).toBe(`${tricky}\n`);
  });

  it('does not rewrite a stream with no comment', async () => {
    let ref: PDFRef | undefined;
    const document = await reopened((built) => {
      ref = flated(built.context, '0 g 0 0 5 5 re f');
      addPage(built, ref);
    });
    const before = document.context.lookup(ref);
    expect(stripContentComments(document)).toEqual({
      streamsRewritten: 0,
      commentsRemoved: 0,
      couldNotCheckPages: [],
    });
    expect(document.context.lookup(ref)).toBe(before);
  });

  it('reports an undecodable stream on every page reaching it and leaves it untouched', async () => {
    let jpeg: PDFRef | undefined;
    const document = await reopened((built) => {
      const { context } = built;
      jpeg = stream(context, `% ${SECRET}\n0 0 5 5 re f`, {
        Filter: 'DCTDecode',
        Subtype: 'Form',
        BBox: [0, 0, 5, 5],
      });
      const shared = context.register(dict(context, { XObject: { Fm: jpeg } }));
      addPage(built, stream(context, '/Fm Do'));
      addPage(built, stream(context, `/Fm Do % ${SECRET}`));
      addPage(built, stream(context, '0 g'));
      built.getPage(0).node.set(PDFName.Resources, shared);
      built.getPage(1).node.set(PDFName.Resources, shared);
    });
    const before = document.context.lookup(jpeg);
    expect(stripContentComments(document)).toEqual({
      streamsRewritten: 1,
      commentsRemoved: 1,
      couldNotCheckPages: [1, 2],
    });
    expect(document.context.lookup(jpeg)).toBe(before);
  });

  it('reports a predictor it would decode wrongly, and a picture it cannot prove ends', async () => {
    const document = await reopened((built) => {
      const { context } = built;
      addPage(built, stream(context, `% ${SECRET}\n0 g`, { DecodeParms: { Predictor: 12 } }));
      addPage(built, stream(context, `BI /W 9 /H 9 /CS /G /BPC 8 /F /Fl ID x\nEI % ${SECRET}\n`));
    });
    expect(stripContentComments(document)).toEqual({
      streamsRewritten: 0,
      commentsRemoved: 0,
      couldNotCheckPages: [1, 2],
    });
  });

  it('holds back every part of a page whose other part cannot be read', async () => {
    let first: PDFRef | undefined;
    const document = await reopened((built) => {
      first = stream(built.context, `q % ${SECRET}\n`);
      addPage(built, [first, stream(built.context, 'BT (100% never closed')]);
    });
    const before = document.context.lookup(first);
    expect(stripContentComments(document)).toMatchObject({
      streamsRewritten: 0,
      couldNotCheckPages: [1],
    });
    expect(document.context.lookup(first)).toBe(before);
  });

  it('keeps a bare `%` where a part ends inside a comment and another part follows', async () => {
    const parts: PDFRef[] = [];
    const document = await reopened((built) => {
      parts.push(stream(built.context, `q 1 0 0 1 5 5 cm % ${SECRET} tail`));
      parts.push(stream(built.context, `0 g\nQ % ${SECRET} last`));
      addPage(built, parts);
    });
    expect(stripContentComments(document).commentsRemoved).toBe(2);
    const [first, last] = parts.map((ref) => text(bytesAt(document, ref)));
    expect([first, last]).toEqual(['q 1 0 0 1 5 5 cm %', '0 g\nQ ']);
  });

  it('checks nothing in an encrypted file and names every page', async () => {
    const built = await PDFDocument.create({ updateMetadata: false });
    addPage(built, stream(built.context, `% ${SECRET}\n0 g`));
    addPage(built, stream(built.context, '0 g'));
    built.context.trailerInfo.Encrypt = built.context.register(dict(built.context, { V: 1 }));
    const bytes = await built.save({ useObjectStreams: false });
    const document = await PDFDocument.load(bytes, { ignoreEncryption: true });
    expect(document.isEncrypted).toBe(true);
    expect(stripContentComments(document)).toEqual({
      streamsRewritten: 0,
      commentsRemoved: 0,
      couldNotCheckPages: [1, 2],
    });
  });
});

/** The /Subtype of every object still holding /Alternates: a stream's from its dictionary. */
function stillAlternate(document: PDFDocument): string[] {
  return document.context.enumerateIndirectObjects().flatMap(([, object]) => {
    const held = object instanceof PDFStream ? object.dict : object;
    if (!(held instanceof PDFDict) || !held.has(PDFName.of('Alternates'))) return [];
    return [
      `${object instanceof PDFStream ? 'stream' : 'dict'} ${String(held.get(PDFName.of('Subtype')))}`,
    ];
  });
}

describe('dropImageAlternates – picture versions no viewer shows', () => {
  it('removes /Alternates from pictures only and counts them', async () => {
    const document = await reopened((built) => {
      const { context } = built;
      const gray = { ColorSpace: 'DeviceGray', BitsPerComponent: 8 };
      const image = { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ...gray };
      const alternates = [
        { Image: stream(context, latin1('\x00'), image), DefaultForPrinting: true },
      ];
      const [first, second] = [1, 2].map(() =>
        stream(context, latin1('\xff'), { ...image, Alternates: alternates })
      );
      const odd = form(context, '0 g');
      (context.lookup(odd) as PDFStream).dict.set(PDFName.of('Alternates'), context.obj([]));
      // A dictionary that only looks like a picture is not one.
      context.register(dict(context, { Subtype: 'Image', Alternates: [] }));
      addPage(built, stream(context, '/A Do /B Do /C Do /D Do'), () => ({
        XObject: { A: first, B: second, C: stream(context, latin1('\x80'), image), D: odd },
      }));
    });
    expect(dropImageAlternates(document)).toBe(2);
    expect(stillAlternate(document).sort()).toEqual(['dict /Image', 'stream /Form']);
    expect(dropImageAlternates(document)).toBe(0);
  });
});
