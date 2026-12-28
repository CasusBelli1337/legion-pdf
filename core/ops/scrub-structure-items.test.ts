/**
 * The document-structure lines of "Remove hidden information", proved the
 * forensic way: plant a unique marker in one carrier, remove, save through the
 * app's own writer (which sweeps out everything nothing reaches), and search
 * the raw and inflated bytes for the marker in every encoding.
 */

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFString } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { readPageText } from '@core/edit';
import { decoderFor } from '@core/edit/inspect-text';
import { writeOutline } from './bookmarks-write';
import { savePdf } from './pdf-io';
import { forensicHits } from './scrub-forensics.testkit';
import {
  fakeFont,
  fontList,
  formXObject,
  link,
  pages,
  placeForm,
  rawPage,
  reloaded,
  tagged,
} from './scrub-items-plant.testkit';
import { utf16Literal } from './scrub-plant.testkit';
import {
  altTextFindings,
  bookmarkCount,
  linkAddressCount,
  pageLabelCount,
  removeAltText,
  removeBookmarks,
  removeLinkAddresses,
  removePageLabels,
  removeSearchIndex,
  removeUnusedDestinations,
  removeUnusedFonts,
  unusedDestinations,
} from './scrub-structure-items';

const LOAD = { updateMetadata: false } as const;
const TEXT = 'BT /F1 12 Tf 50 300 Td (Visible words here) Tj ET';

async function saved(document: PDFDocument): Promise<Uint8Array> {
  return savePdf(document);
}

/**
 * Each marker survives the app's own save when nothing is removed – so the
 * zero after removal is the removal's doing, not the sweep's or the fixture's.
 */
async function expectPlanted(document: PDFDocument, ...markers: string[]): Promise<void> {
  const untouched = await savePdf(await reloaded(document));
  for (const marker of markers) expect(forensicHits(untouched, marker)).toBeGreaterThan(0);
}

/**
 * For fonts a page never uses: since the write guard (R3-C1) the app's own save
 * drops them too, so the fixture is proved planted by a raw write instead.
 */
async function expectWritten(document: PDFDocument, ...markers: string[]): Promise<void> {
  const raw = await (await reloaded(document)).save();
  for (const marker of markers) expect(forensicHits(raw, marker)).toBeGreaterThan(0);
}

async function pageText(bytes: Uint8Array): Promise<string> {
  const document = await PDFDocument.load(bytes, LOAD);
  const text = await readPageText(document, 1);
  return text.glyphs.map(decoderFor(text.codecs)).join('');
}

function utf16Hex(value: string): string {
  return `FEFF${Buffer.from(value, 'utf16le').swap16().toString('hex').toUpperCase()}`;
}

describe('bookmarks', () => {
  it('removes every bookmark title, nested ones included', async () => {
    const document = await rawPage(TEXT);
    writeOutline(document, [
      {
        title: 'ZQXBOOKMARKTOP',
        page: 1,
        children: [{ title: 'ZQXBOOKMARKKID', page: 1, children: [] }],
      },
    ]);
    document.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
    const loaded = await reloaded(document);
    expect(bookmarkCount(loaded)).toBe(2);
    await expectPlanted(loaded, 'ZQXBOOKMARKTOP', 'ZQXBOOKMARKKID');
    expect(removeBookmarks(loaded)).toBe(2);
    const bytes = await saved(loaded);
    expect(forensicHits(bytes, 'ZQXBOOKMARKTOP')).toBe(0);
    expect(forensicHits(bytes, 'ZQXBOOKMARKKID')).toBe(0);
    const after = await PDFDocument.load(bytes, LOAD);
    expect(bookmarkCount(after)).toBe(0);
    expect(after.catalog.has(PDFName.of('PageMode'))).toBe(false);
  });
});

describe('alternate text in the structure tree', () => {
  async function taggedPage(figureAlt: string, spanActual: string): Promise<PDFDocument> {
    const document = await rawPage(`/P <</MCID 0>> BDC ${TEXT} EMC`);
    const page = document.getPage(0);
    const mcr = document.context.obj({ Type: 'MCR', Pg: page.ref, MCID: 0 });
    tagged(document, [
      { S: 'Figure', Pg: page.ref, Alt: PDFString.of(figureAlt) },
      { S: 'Span', K: mcr, ActualText: utf16Literal(spanActual) },
    ]);
    return reloaded(document);
  }

  it('finds and removes /Alt and /ActualText, and the tree itself stays', async () => {
    const document = await taggedPage('ZQXFIGUREALT', 'ZQXSPANACTUAL');
    expect(await altTextFindings(document)).toEqual({ count: 2, mismatched: 2, pages: [1] });
    await expectPlanted(document, 'ZQXFIGUREALT', 'ZQXSPANACTUAL');
    expect(removeAltText(document)).toBe(2);
    const bytes = await saved(document);
    expect(forensicHits(bytes, 'ZQXFIGUREALT')).toBe(0);
    expect(forensicHits(bytes, 'ZQXSPANACTUAL')).toBe(0);
    const after = await PDFDocument.load(bytes, LOAD);
    expect(after.catalog.has(PDFName.of('StructTreeRoot'))).toBe(true);
    expect((await altTextFindings(after)).count).toBe(0);
  });

  it('does not flag replacement text that says what the page says', async () => {
    const document = await taggedPage('Visible WORDS', 'words   here');
    expect(await altTextFindings(document)).toEqual({ count: 2, mismatched: 0, pages: [1] });
  });

  it('flags replacement text the page does not show', async () => {
    const document = await taggedPage('Visible words', 'Settlement at ninety thousand');
    expect((await altTextFindings(document)).mismatched).toBe(1);
  });

  it('reads kids that are bare tag ids, and takes a page from a kid that names one', async () => {
    const document = await rawPage(`/P <</MCID 0>> BDC ${TEXT} EMC`);
    const { context } = document;
    const leaf = context.register(
      context.obj({ Type: 'StructElem', S: 'P', Pg: document.getPage(0).ref, K: 0 })
    );
    tagged(document, [
      { S: 'Span', K: 0, ActualText: PDFString.of('ZQXNOPAGEACTUAL') },
      { S: 'Sect', K: [leaf], Alt: PDFString.of('ZQXKIDPAGEALT') },
    ]);
    const loaded = await reloaded(document);
    expect(await altTextFindings(loaded)).toEqual({ count: 2, mismatched: 2, pages: [1] });
    expect(removeAltText(loaded)).toBe(2);
    const bytes = await saved(loaded);
    expect(forensicHits(bytes, 'ZQXNOPAGEACTUAL')).toBe(0);
    expect(forensicHits(bytes, 'ZQXKIDPAGEALT')).toBe(0);
  });

  it('removes /E (an expansion) without comparing it to the page', async () => {
    const document = await rawPage(TEXT);
    tagged(document, [{ S: 'Span', Pg: document.getPage(0).ref, E: PDFString.of('ZQXEXPANSION') }]);
    const loaded = await reloaded(document);
    expect(await altTextFindings(loaded)).toEqual({ count: 1, mismatched: 0, pages: [1] });
    await expectPlanted(loaded, 'ZQXEXPANSION');
    expect(removeAltText(loaded)).toBe(1);
    expect(forensicHits(await saved(loaded), 'ZQXEXPANSION')).toBe(0);
  });
});

describe('replacement text inside the drawing instructions', () => {
  it('splices out an inline /ActualText and leaves the drawing and its tag id', async () => {
    const document = await rawPage(
      `/Span <</ActualText (ZQXINLINEACTUAL) /MCID 0>> BDC ${TEXT} EMC`
    );
    expect(await altTextFindings(document)).toEqual({ count: 1, mismatched: 1, pages: [1] });
    await expectPlanted(document, 'ZQXINLINEACTUAL');
    expect(removeAltText(document)).toBe(1);
    const bytes = await saved(document);
    expect(forensicHits(bytes, 'ZQXINLINEACTUAL')).toBe(0);
    expect(await pageText(bytes)).toBe('Visible words here');
    expect(forensicHits(bytes, '/MCID 0')).toBeGreaterThan(0);
  });

  it('does not flag inline replacement text matching the page', async () => {
    const document = await rawPage(`/Span <</ActualText (visible WORDS here)>> BDC ${TEXT} EMC`);
    expect((await altTextFindings(document)).mismatched).toBe(0);
  });

  it('removes a UTF-16 hex /ActualText', async () => {
    const hex = utf16Hex('ZQXHEXACTUAL');
    const document = await rawPage(`/Span <</ActualText <${hex}>>> BDC ${TEXT} EMC`);
    expect((await altTextFindings(document)).count).toBe(1);
    await expectPlanted(document, 'ZQXHEXACTUAL');
    expect(removeAltText(document)).toBe(1);
    expect(forensicHits(await saved(document), 'ZQXHEXACTUAL')).toBe(0);
  });

  it('takes only top-level entries of the property list', async () => {
    const list =
      '<</Nested <</ActualText (inner value)>> /Arr [/ActualText (array value)] /ActualText (ZQXTOPLEVEL)>>';
    const document = await rawPage(`/Span ${list} BDC ${TEXT} EMC`);
    expect((await altTextFindings(document)).count).toBe(1);
    await expectPlanted(document, 'ZQXTOPLEVEL');
    expect(removeAltText(document)).toBe(1);
    const bytes = await saved(document);
    expect(forensicHits(bytes, 'ZQXTOPLEVEL')).toBe(0);
    expect(forensicHits(bytes, 'inner value')).toBeGreaterThan(0);
    expect(await pageText(bytes)).toBe('Visible words here');
  });

  it('removes /ActualText from a named property list', async () => {
    const document = await rawPage(`/Span /MC0 BDC ${TEXT} EMC`);
    const props = document.context.obj({ MC0: { ActualText: PDFString.of('ZQXNAMEDPROPS') } });
    document.getPage(0).node.Resources()?.set(PDFName.of('Properties'), props);
    const loaded = await reloaded(document);
    expect((await altTextFindings(loaded)).count).toBe(1);
    await expectPlanted(loaded, 'ZQXNAMEDPROPS');
    expect(removeAltText(loaded)).toBe(1);
    expect(forensicHits(await saved(loaded), 'ZQXNAMEDPROPS')).toBe(0);
  });

  it('removes /ActualText inside a reusable graphic', async () => {
    const document = await rawPage('q /Fx Do Q');
    const fonts = fontList(document, {});
    const form = formXObject(
      document,
      '/Span <</ActualText (ZQXFORMACTUAL)>> BDC EMC',
      document.context.obj({ Font: fonts })
    );
    placeForm(document.getPage(0), 'Fx', form);
    const loaded = await reloaded(document);
    expect(await altTextFindings(loaded)).toEqual({ count: 1, mismatched: 1, pages: [] });
    await expectPlanted(loaded, 'ZQXFORMACTUAL');
    expect(removeAltText(loaded)).toBe(1);
    expect(forensicHits(await saved(loaded), 'ZQXFORMACTUAL')).toBe(0);
  });
});

describe('link addresses', () => {
  async function linked(entries: Record<string, unknown>): Promise<PDFDocument> {
    const document = await pages(2, () => TEXT);
    const [first, second] = document.getPages();
    if (first === undefined || second === undefined) throw new Error('fixture pages missing');
    link(first, { Dest: [second.ref, PDFName.of('Fit')] });
    link(first, entries);
    return reloaded(document);
  }

  const carriers: [string, string, () => Record<string, unknown>][] = [
    [
      'a web address',
      'ZQXWEBADDRESS',
      () => ({ A: { S: 'URI', URI: PDFString.of('https://example.test/ZQXWEBADDRESS') } }),
    ],
    [
      'another file',
      'ZQXOTHERFILE',
      () => ({ A: { S: 'GoToR', F: PDFString.of('C:/Cases/ZQXOTHERFILE.pdf'), D: [0, 'Fit'] } }),
    ],
    ['a program', 'ZQXPROGRAM', () => ({ A: { S: 'Launch', F: PDFString.of('ZQXPROGRAM.exe') } })],
    [
      'a chained web address',
      'ZQXCHAINED',
      () => ({
        A: {
          S: 'GoTo',
          D: [0, 'Fit'],
          Next: { S: 'URI', URI: PDFString.of('https://example.test/ZQXCHAINED') },
        },
      }),
    ],
  ];

  for (const [label, marker, entries] of carriers) {
    it(`removes a link to ${label} and keeps the internal link`, async () => {
      const document = await linked(entries());
      expect(linkAddressCount(document)).toBe(1);
      await expectPlanted(document, marker);
      expect(removeLinkAddresses(document)).toBe(1);
      const bytes = await saved(document);
      expect(forensicHits(bytes, marker)).toBe(0);
      const kept = (await PDFDocument.load(bytes, LOAD)).getPage(0).node.Annots();
      expect(kept?.size()).toBe(1);
      expect(kept?.lookupMaybe(0, PDFDict)?.has(PDFName.of('Dest'))).toBe(true);
    });
  }

  it('clears a remembered web address from an internal link, and the base address', async () => {
    const document = await linked({
      Dest: [0, 'Fit'],
      PA: { S: 'URI', URI: PDFString.of('https://example.test/ZQXREMEMBERED') },
    });
    document.catalog.set(
      PDFName.of('URI'),
      document.context.obj({ Base: PDFString.of('https://example.test/ZQXBASE/') })
    );
    expect(linkAddressCount(document)).toBe(2);
    await expectPlanted(document, 'ZQXREMEMBERED', 'ZQXBASE');
    expect(removeLinkAddresses(document)).toBe(2);
    const bytes = await saved(document);
    expect(forensicHits(bytes, 'ZQXREMEMBERED')).toBe(0);
    expect(forensicHits(bytes, 'ZQXBASE')).toBe(0);
    expect((await PDFDocument.load(bytes, LOAD)).getPage(0).node.Annots()?.size()).toBe(2);
  });

  it('leaves no trace of a removed link a tagged file also points at', async () => {
    const document = await pages(1, () => TEXT);
    const page = document.getPage(0);
    const ref = link(page, {
      A: { S: 'URI', URI: PDFString.of('https://example.test/ZQXTAGGEDLINK') },
    });
    tagged(document, [{ S: 'Link', Pg: page.ref, K: { Type: 'OBJR', Obj: ref, Pg: page.ref } }]);
    const loaded = await reloaded(document);
    await expectPlanted(loaded, 'ZQXTAGGEDLINK');
    expect(removeLinkAddresses(loaded)).toBe(1);
    expect(forensicHits(await saved(loaded), 'ZQXTAGGEDLINK')).toBe(0);
  });
});

describe('unused named destinations', () => {
  function destTree(document: PDFDocument, names: string[]): void {
    const page = document.getPage(0).ref;
    const leaf = (name: string): PDFRef =>
      document.context.register(
        document.context.obj({
          Names: [PDFString.of(name), [page, 'Fit']],
          Limits: [PDFString.of(name), PDFString.of(name)],
        })
      );
    const kids = [...names].sort().map(leaf);
    document.catalog.set(PDFName.of('Names'), document.context.obj({ Dests: { Kids: kids } }));
  }

  it('removes the unused name, keeps the used one, and its link still lands', async () => {
    const document = await pages(1, () => TEXT);
    destTree(document, ['Kept place', 'ZQXUNUSEDPLACE']);
    link(document.getPage(0), { Dest: PDFString.of('Kept place') });
    const loaded = await reloaded(document);
    expect(unusedDestinations(loaded)).toBe(1);
    await expectPlanted(loaded, 'ZQXUNUSEDPLACE');
    expect(removeUnusedDestinations(loaded)).toBe(1);
    const bytes = await saved(loaded);
    expect(forensicHits(bytes, 'ZQXUNUSEDPLACE')).toBe(0);
    const after = await PDFDocument.load(bytes, LOAD);
    const tree = after.catalog
      .lookup(PDFName.of('Names'), PDFDict)
      .lookup(PDFName.of('Dests'), PDFDict);
    const names = tree.lookup(PDFName.of('Names'), PDFArray);
    expect(names.lookup(0, PDFString).decodeText()).toBe('Kept place');
    const target = names.lookup(1, PDFArray).get(0);
    expect(target instanceof PDFRef && target.tag).toBe(after.getPage(0).ref.tag);
    expect(unusedDestinations(after)).toBe(0);
  });

  it('removes an unused legacy name and keeps one a go-to action and a bookmark use', async () => {
    const document = await pages(1, () => TEXT);
    const fit = [document.getPage(0).ref, 'Fit'];
    document.catalog.set(
      PDFName.of('Dests'),
      document.context.obj({ Used: fit, Marked: fit, ZQXLEGACYNAME: fit })
    );
    link(document.getPage(0), { A: { S: 'GoTo', D: PDFName.of('Used') } });
    writeOutline(document, [{ title: 'Chapter', page: 1, children: [] }]);
    const outline = document.catalog.lookup(PDFName.of('Outlines'), PDFDict);
    const item = outline.lookup(PDFName.of('First'), PDFDict);
    item.set(PDFName.of('Dest'), PDFName.of('Marked'));
    const loaded = await reloaded(document);
    expect(unusedDestinations(loaded)).toBe(1);
    await expectPlanted(loaded, 'ZQXLEGACYNAME');
    expect(removeUnusedDestinations(loaded)).toBe(1);
    const bytes = await saved(loaded);
    expect(forensicHits(bytes, 'ZQXLEGACYNAME')).toBe(0);
    const legacy = (await PDFDocument.load(bytes, LOAD)).catalog.lookup(
      PDFName.of('Dests'),
      PDFDict
    );
    expect(
      legacy
        .keys()
        .map((key) => key.decodeText())
        .sort()
    ).toEqual(['Marked', 'Used']);
  });
});

describe('page labels', () => {
  it('removes a page-label prefix', async () => {
    const document = await rawPage(TEXT);
    document.catalog.set(
      PDFName.of('PageLabels'),
      document.context.obj({ Nums: [0, { S: 'D', P: PDFString.of('ZQXLABELPREFIX-') }] })
    );
    const loaded = await reloaded(document);
    expect(pageLabelCount(loaded)).toBe(1);
    await expectPlanted(loaded, 'ZQXLABELPREFIX');
    expect(removePageLabels(loaded)).toBe(1);
    expect(forensicHits(await saved(loaded), 'ZQXLABELPREFIX')).toBe(0);
  });
});

describe('embedded search index', () => {
  it('removes the /SearchIndex entry and keeps other application data', async () => {
    const document = await rawPage(TEXT);
    const { context } = document;
    const index = context.register(context.stream('ZQXSEARCHINDEXWORDS', {}));
    document.catalog.set(
      PDFName.of('PieceInfo'),
      context.obj({ SearchIndex: { Private: index }, OtherApp: { Private: PDFString.of('kept') } })
    );
    const loaded = await reloaded(document);
    await expectPlanted(loaded, 'ZQXSEARCHINDEXWORDS');
    expect(removeSearchIndex(loaded)).toBe(1);
    const bytes = await saved(loaded);
    expect(forensicHits(bytes, 'ZQXSEARCHINDEXWORDS')).toBe(0);
    const pieceInfo = (await PDFDocument.load(bytes, LOAD)).catalog.lookup(
      PDFName.of('PieceInfo'),
      PDFDict
    );
    expect(pieceInfo.has(PDFName.of('OtherApp'))).toBe(true);
    expect(removeSearchIndex(await PDFDocument.load(bytes, LOAD))).toBe(0);
  });

  it('drops /PieceInfo when the index was all it held', async () => {
    const document = await rawPage(TEXT);
    document.catalog.set(
      PDFName.of('PieceInfo'),
      document.context.obj({ SearchIndex: { Private: PDFString.of('ZQXONLYINDEX') } })
    );
    const loaded = await reloaded(document);
    await expectPlanted(loaded, 'ZQXONLYINDEX');
    expect(removeSearchIndex(loaded)).toBe(1);
    expect(loaded.catalog.has(PDFName.of('PieceInfo'))).toBe(false);
    expect(forensicHits(await saved(loaded), 'ZQXONLYINDEX')).toBe(0);
  });
});

describe('unused fonts', () => {
  it('removes a listed font no instruction uses, program and all; the used one stays', async () => {
    const document = await pages(1, () => 'BT /F1 12 Tf 50 300 Td ( ) Tj ET');
    const fonts = fontList(document, {
      F1: fakeFont(document, 'ZQXUSEDFONT'),
      F2: fakeFont(document, 'ZQXUNUSEDFONT'),
    });
    document.getPage(0).node.Resources()?.set(PDFName.Font, fonts);
    const loaded = await reloaded(document);
    await expectWritten(loaded, 'ZQXUNUSEDFONT');
    expect(removeUnusedFonts(loaded)).toBe(1);
    const bytes = await saved(loaded);
    expect(forensicHits(bytes, 'ZQXUNUSEDFONT')).toBe(0);
    expect(forensicHits(bytes, 'ZQXUSEDFONT')).toBeGreaterThan(0);
  });

  it('keeps a font in a list two pages share when only one page uses it', async () => {
    const document = await pages(2, (index) => (index === 0 ? 'BT /F2 12 Tf ( ) Tj ET' : 'BT ET'));
    const shared = document.context.register(
      document.context.obj({
        Font: fontList(document, {
          F2: fakeFont(document, 'ZQXSHAREDFONT'),
          F3: fakeFont(document, 'ZQXNOBODYFONT'),
        }),
      })
    );
    for (const page of document.getPages()) page.node.set(PDFName.Resources, shared);
    const loaded = await reloaded(document);
    await expectWritten(loaded, 'ZQXNOBODYFONT');
    expect(removeUnusedFonts(loaded)).toBe(1);
    const bytes = await saved(loaded);
    expect(forensicHits(bytes, 'ZQXSHAREDFONT')).toBeGreaterThan(0);
    expect(forensicHits(bytes, 'ZQXNOBODYFONT')).toBe(0);
  });

  it('reads fonts inherited from the page tree across every page that inherits them', async () => {
    const document = await pages(2, (index) => `BT /F${index + 1} 12 Tf ( ) Tj ET`);
    const tree = document.catalog.lookup(PDFName.of('Pages'), PDFDict);
    const fonts = fontList(document, {
      F1: fakeFont(document, 'ZQXINHERITONE'),
      F2: fakeFont(document, 'ZQXINHERITTWO'),
      F3: fakeFont(document, 'ZQXINHERITNONE'),
    });
    tree.set(PDFName.Resources, document.context.obj({ Font: fonts }));
    for (const page of document.getPages()) page.node.delete(PDFName.Resources);
    const loaded = await reloaded(document);
    await expectWritten(loaded, 'ZQXINHERITNONE');
    expect(removeUnusedFonts(loaded)).toBe(1);
    const bytes = await saved(loaded);
    expect(forensicHits(bytes, 'ZQXINHERITONE')).toBeGreaterThan(0);
    expect(forensicHits(bytes, 'ZQXINHERITTWO')).toBeGreaterThan(0);
    expect(forensicHits(bytes, 'ZQXINHERITNONE')).toBe(0);
  });

  it('keeps a font a graphic without resources of its own sets by name', async () => {
    const document = await pages(1, () => 'q /Fx Do Q');
    const page = document.getPage(0);
    page.node
      .Resources()
      ?.set(PDFName.Font, fontList(document, { F2: fakeFont(document, 'ZQXBORROWEDFONT') }));
    placeForm(page, 'Fx', formXObject(document, 'BT /F2 10 Tf ( ) Tj ET'));
    const loaded = await reloaded(document);
    expect(removeUnusedFonts(loaded)).toBe(0);
    expect(forensicHits(await saved(loaded), 'ZQXBORROWEDFONT')).toBeGreaterThan(0);
  });

  it('does not count a font a graphic still uses as gone', async () => {
    const document = await pages(1, () => 'q /Fx Do Q');
    const page = document.getPage(0);
    const font = fakeFont(document, 'ZQXGRAPHICFONT');
    page.node.Resources()?.set(PDFName.Font, fontList(document, { F2: font }));
    const formResources = document.context.obj({ Font: fontList(document, { G1: font }) });
    placeForm(page, 'Fx', formXObject(document, 'BT /G1 10 Tf ( ) Tj ET', formResources));
    const loaded = await reloaded(document);
    expect(removeUnusedFonts(loaded)).toBe(0);
    expect(
      loaded.getPage(0).node.Resources()?.lookup(PDFName.Font, PDFDict).has(PDFName.of('F2'))
    ).toBe(false);
    expect(forensicHits(await saved(loaded), 'ZQXGRAPHICFONT')).toBeGreaterThan(0);
  });

  it('leaves the form defaults to the save, which keeps a font a field still names', async () => {
    const document = await pages(1, () => 'BT ET');
    const fonts = fontList(document, { Helv: fakeFont(document, 'ZQXFORMDEFAULTFONT') });
    document.getPage(0).node.Resources()?.set(PDFName.Font, fonts);
    document.catalog.set(
      PDFName.of('AcroForm'),
      document.context.obj({ Fields: [], DA: PDFString.of('/Helv 0 Tf 0 g'), DR: { Font: fonts } })
    );
    const loaded = await reloaded(document);
    expect(removeUnusedFonts(loaded)).toBe(0);
    expect(forensicHits(await saved(loaded), 'ZQXFORMDEFAULTFONT')).toBeGreaterThan(0);
  });

  // R4-C1: a default font or picture nothing names no longer rides along.
  it('lets the save drop a form default nothing names', async () => {
    const document = await pages(1, () => 'BT ET');
    const fonts = fontList(document, { Helv: fakeFont(document, 'ZQXORPHANDEFAULTFONT') });
    document.catalog.set(
      PDFName.of('AcroForm'),
      document.context.obj({ Fields: [], DR: { Font: fonts } })
    );
    const loaded = await reloaded(document);
    expect(forensicHits(await saved(loaded), 'ZQXORPHANDEFAULTFONT')).toBe(0);
  });

  it('keeps every font of a page whose instructions cannot be decoded', async () => {
    const document = await pages(1, () => 'BT ET');
    const page = document.getPage(0);
    const { context } = document;
    const unreadable = context.stream('not decodable', { Filter: 'JBIG2Decode' });
    page.node.set(PDFName.Contents, context.register(unreadable));
    const fonts = fontList(document, { F2: fakeFont(document, 'ZQXUNREADABLEFONT') });
    page.node.Resources()?.set(PDFName.Font, fonts);
    const loaded = await reloaded(document);
    expect(removeUnusedFonts(loaded)).toBe(0);
    expect(forensicHits(await saved(loaded), 'ZQXUNREADABLEFONT')).toBeGreaterThan(0);
  });

  it('touches nothing in an encrypted file, whose streams it cannot read', async () => {
    const document = await pages(1, () => 'BT ET');
    const fonts = fontList(document, { F2: fakeFont(document, 'ZQXENCRYPTEDFONT') });
    document.getPage(0).node.Resources()?.set(PDFName.Font, fonts);
    document.context.trailerInfo.Encrypt = document.context.obj({ Filter: 'Standard' });
    expect(removeUnusedFonts(document)).toBe(0);
    expect(fonts.has(PDFName.of('F2'))).toBe(true);
  });

  it('proves the save sweep drops a font nothing references any more', async () => {
    const document = await pages(1, () => 'BT ET');
    const fonts = fontList(document, { F9: fakeFont(document, 'ZQXORPHANFONT') });
    document.getPage(0).node.Resources()?.set(PDFName.Font, fonts);
    const loaded = await reloaded(document);
    await expectWritten(loaded, 'ZQXORPHANFONT');
    // Unhooked by hand, not by the remover: the save alone must finish the job.
    loaded.getPage(0).node.Resources()?.lookup(PDFName.Font, PDFDict).delete(PDFName.of('F9'));
    expect(forensicHits(await loaded.save(), 'ZQXORPHANFONT')).toBeGreaterThan(0);
    expect(forensicHits(await savePdf(loaded), 'ZQXORPHANFONT')).toBe(0);
  });
});

describe('a file with nothing to remove', () => {
  it('counts zero everywhere and changes nothing', async () => {
    const document = await rawPage(TEXT);
    expect(bookmarkCount(document)).toBe(0);
    expect(await altTextFindings(document)).toEqual({ count: 0, mismatched: 0, pages: [] });
    expect(linkAddressCount(document)).toBe(0);
    expect(unusedDestinations(document)).toBe(0);
    expect(pageLabelCount(document)).toBe(0);
    expect(removeSearchIndex(document)).toBe(0);
    expect(removeUnusedFonts(document)).toBe(0);
    expect(removeAltText(document)).toBe(0);
    expect(await pageText(await saved(document))).toBe('Visible words here');
  });

  it('does not trip over a key that is a name in one dictionary and an array in another', async () => {
    const document = await rawPage(TEXT);
    // A portfolio's sort order holds /S as an array; an action holds /S as a name.
    const sort = { S: [PDFName.of('Name'), PDFName.of('Size')] };
    document.catalog.set(PDFName.of('Collection'), document.context.obj({ Sort: sort }));
    const loaded = await reloaded(document);
    expect(unusedDestinations(loaded)).toBe(0);
    expect(removeUnusedDestinations(loaded)).toBe(0);
    expect(linkAddressCount(loaded)).toBe(0);
    expect(removeUnusedFonts(loaded)).toBe(0);
  });
});
