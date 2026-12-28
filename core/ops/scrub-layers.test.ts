import { describe, expect, it } from 'vitest';
import { PDFDict, PDFName } from 'pdf-lib';
import { loadPdf } from './pdf-io';
import { forensicHits } from './scrub-forensics.testkit';
import {
  LayersNotCheckedError,
  hiddenLayers,
  removeHiddenLayers,
  uncheckedLayerPages,
} from './scrub-layers';
import {
  addResource,
  formOf,
  groupAt,
  layeredPdf,
  membershipOf,
  noteOf,
  pageContent,
  pictureOf,
  runOf,
  scrubbed,
  text,
} from './scrub-layers-fixtures.testkit';

const OFF_NAME = 'ZQXLAYERDRAFTNOTES';
const ON_NAME = 'ZQXLAYERFILEDCOPY';
const OFF_AND_ON = [{ name: OFF_NAME, off: true }, { name: ON_NAME }];

describe('hidden layers', () => {
  it('removes text on a switched-off layer and the layer name, and keeps visible text drawn', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: `/OC /L0 BDC q ${text('ZQXOFFLAYERTEXT', 200)} Q EMC\n/OC /L1 BDC q ${text('ZQXONLAYERTEXT', 100)} Q EMC`,
    });
    expect(out.before).toEqual({ count: 1, pages: [1] });
    expect(out.result).toEqual({ layersRemoved: 1, pagesChanged: [1] });
    expect(forensicHits(out.bytes, 'ZQXOFFLAYERTEXT')).toBe(0);
    expect(forensicHits(out.bytes, OFF_NAME)).toBe(0);
    expect(forensicHits(out.bytes, 'ZQXONLAYERTEXT')).toBeGreaterThan(0);
    expect(out.runsAfter.map((run) => run.text)).toEqual(['ZQXONLAYERTEXT']);
    expect(runOf(out.runsAfter, 'ZQXONLAYERTEXT')).toEqual(runOf(out.runsBefore, 'ZQXONLAYERTEXT'));
  });

  it('leaves no layer machinery: no layer list, no /OC, no names a viewer could switch', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: `/OC /L0 BDC ${text('ZQXGONE', 200)} EMC /OC /L1 BDC ${text('ZQXKEPT', 100)} EMC`,
    });
    expect(out.saved.catalog.has(PDFName.of('OCProperties'))).toBe(false);
    expect(forensicHits(out.bytes, ON_NAME)).toBe(0);
    expect(forensicHits(out.bytes, '/OC')).toBe(0);
    expect(pageContent(out.saved)).not.toMatch(/BDC|EMC/);
    expect(hiddenLayers(out.saved)).toMatchObject({ count: 0, pages: [] });
  });

  it('keeps visible text in place when hidden text shared its line', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: `BT /F1 12 Tf 20 200 Td /OC /L0 BDC (ZQXOFFINLINE) Tj EMC (ZQXSAMELINE) Tj ET`,
    });
    expect(forensicHits(out.bytes, 'ZQXOFFINLINE')).toBe(0);
    const before = runOf(out.runsBefore, 'ZQXSAMELINE');
    expect(before?.x).toBeGreaterThan(100);
    expect(runOf(out.runsAfter, 'ZQXSAMELINE')?.x).toBeCloseTo(before?.x ?? 0, 6);
  });

  it("keeps the line move of a hidden ' show, so the next line stays on its line", async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: `BT /F1 12 Tf 14 TL 20 200 Td /OC /L0 BDC (ZQXQUOTEHIDDEN) ' EMC (ZQXNEXTLINE) Tj ET`,
    });
    expect(forensicHits(out.bytes, 'ZQXQUOTEHIDDEN')).toBe(0);
    expect(runOf(out.runsAfter, 'ZQXNEXTLINE')).toEqual(runOf(out.runsBefore, 'ZQXNEXTLINE'));
  });

  it('keeps the colour a hidden span set for the visible drawing after it', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: '/OC /L0 BDC 1 0 0 rg 0 0 50 50 re f EMC 60 60 50 50 re f',
    });
    const content = pageContent(out.saved);
    expect(content).toContain('1 0 0 rg');
    expect(content).toContain('60 60 50 50 re f');
    expect(content).not.toContain('0 0 50 50 re');
  });

  it('removes a picture whose own layer is switched off', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: `q 20 0 0 20 0 0 cm /Im0 Do Q ${text('ZQXBESIDEPICTURE', 100)}`,
      build: (l) => addResource(l, 'XObject', 'Im0', pictureOf(l, 'ZQXPICTUREOFF', l.groups[0])),
    });
    expect(out.before).toEqual({ count: 1, pages: [1] });
    expect(forensicHits(out.bytes, 'ZQXPICTUREOFF')).toBe(0);
    expect(pageContent(out.saved)).not.toContain('Do');
    expect(forensicHits(out.bytes, 'ZQXBESIDEPICTURE')).toBeGreaterThan(0);
  });

  it('removes a picture painted only on a hidden layer, and keeps one also painted outside it', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: '/OC /L0 BDC q /Im1 Do /Im2 Do Q EMC q /Im2 Do Q',
      build: (l) => {
        addResource(l, 'XObject', 'Im1', pictureOf(l, 'ZQXONLYONLAYER'));
        addResource(l, 'XObject', 'Im2', pictureOf(l, 'ZQXPAINTEDTWICE'));
      },
    });
    expect(forensicHits(out.bytes, 'ZQXONLYONLAYER')).toBe(0);
    expect(forensicHits(out.bytes, 'ZQXPAINTEDTWICE')).toBeGreaterThan(0);
    expect(pageContent(out.saved)).toContain('/Im2 Do');
  });

  it('removes an annotation on a switched-off layer and frees one on a visible layer', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: text('ZQXBODYTEXT', 100),
      build: (l) => {
        noteOf(l, 'ZQXNOTEOFF', l.groups[0]);
        noteOf(l, 'ZQXNOTEON', l.groups[1]);
      },
    });
    expect(out.before.pages).toEqual([1]);
    expect(forensicHits(out.bytes, 'ZQXNOTEOFF')).toBe(0);
    expect(forensicHits(out.bytes, 'ZQXNOTEON')).toBeGreaterThan(0);
    const annots = out.saved.getPage(0).node.Annots();
    expect(annots?.size()).toBe(1);
    expect(annots?.lookup(0, PDFDict).has(PDFName.of('OC'))).toBe(false);
  });

  it('treats an AllOn rule over one visible and one hidden layer as hidden, AnyOn as visible', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: `/OC /M0 BDC ${text('ZQXALLONHIDDEN', 200)} EMC /OC /M1 BDC ${text('ZQXANYONSHOWN', 100)} EMC`,
      build: (l) => {
        const groups = [groupAt(l, 1), groupAt(l, 0)];
        addResource(l, 'Properties', 'M0', membershipOf(l, { groups, policy: 'AllOn' }));
        addResource(l, 'Properties', 'M1', membershipOf(l, { groups, policy: 'AnyOn' }));
      },
    });
    expect(out.before).toEqual({ count: 1, pages: [1] });
    expect(forensicHits(out.bytes, 'ZQXALLONHIDDEN')).toBe(0);
    expect(out.runsAfter.map((run) => run.text)).toEqual(['ZQXANYONSHOWN']);
  });

  it('counts and removes content a rule hides although no layer is switched off', async () => {
    const out = await scrubbed({
      layers: [{ name: ON_NAME }],
      content: `/OC /M0 BDC ${text('ZQXALLOFFRULE', 200)} EMC /OC /M1 BDC ${text('ZQXNOTRULE', 150)} EMC`,
      build: (l) => {
        const group = groupAt(l, 0);
        const notOn = membershipOf(l, { expression: [PDFName.of('Not'), group] });
        addResource(l, 'Properties', 'M0', membershipOf(l, { groups: [group], policy: 'AllOff' }));
        addResource(l, 'Properties', 'M1', notOn);
      },
    });
    expect(out.before).toEqual({ count: 2, pages: [1] });
    expect(forensicHits(out.bytes, 'ZQXALLOFFRULE')).toBe(0);
    expect(forensicHits(out.bytes, 'ZQXNOTRULE')).toBe(0);
  });

  it('refuses, changing nothing, when a visibility expression cannot be evaluated', async () => {
    const document = await loadPdf(
      await layeredPdf({
        layers: OFF_AND_ON,
        content: `/OC /M0 BDC ${text('ZQXUNSURE', 200)} EMC`,
        build: (l) => {
          const expression = [PDFName.of('Xor'), ...l.groups];
          addResource(l, 'Properties', 'M0', membershipOf(l, { expression }));
        },
      })
    );
    const contentBefore = pageContent(document);
    expect(uncheckedLayerPages(document)).toEqual([1]);
    await expect(removeHiddenLayers(document)).rejects.toBeInstanceOf(LayersNotCheckedError);
    expect(pageContent(document)).toBe(contentBefore);
    expect(document.catalog.has(PDFName.of('OCProperties'))).toBe(true);
  });

  it('removes marked content nested inside a hidden span and keeps the rest balanced', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content:
        `/OC /L0 BDC q /P <</MCID 0>> BDC ${text('ZQXNESTEDHIDDEN', 200)} EMC ` +
        `/Span BMC ${text('ZQXNESTEDTOO', 180)} EMC Q EMC ` +
        `/P <</MCID 1>> BDC ${text('ZQXAFTERNEST', 100)} EMC`,
    });
    expect(forensicHits(out.bytes, 'ZQXNESTEDHIDDEN')).toBe(0);
    expect(forensicHits(out.bytes, 'ZQXNESTEDTOO')).toBe(0);
    expect(out.runsAfter.map((run) => run.text)).toEqual(['ZQXAFTERNEST']);
    const content = pageContent(out.saved);
    expect(content.match(/\bBDC\b/g)?.length).toBe(1);
    expect(content.match(/\bEMC\b/g)?.length).toBe(1);
  });

  it('removes a hidden span inside a form XObject and keeps the visible text of the form', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: 'q 1 0 0 1 0 100 cm /Fm0 Do Q',
      build: (l) => {
        const content = `/OC /L0 BDC ${text('ZQXFORMHIDDEN', 20)} EMC ${text('ZQXFORMSHOWN', 40)}`;
        addResource(l, 'XObject', 'Fm0', formOf(l, content, { L0: groupAt(l, 0) }));
      },
    });
    expect(out.before).toEqual({ count: 1, pages: [1] });
    expect(out.result.pagesChanged).toEqual([1]);
    expect(forensicHits(out.bytes, 'ZQXFORMHIDDEN')).toBe(0);
    expect(forensicHits(out.bytes, OFF_NAME)).toBe(0);
    expect(forensicHits(out.bytes, 'ZQXFORMSHOWN')).toBeGreaterThan(0);
  });

  it('steps over an inline image whose data would read as syntax', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content:
        '/OC /L0 BDC q 14 0 0 1 0 0 cm BI /W 14 /H 1 /CS /G /BPC 8 ID ((ZQXINLINEPIX EI Q EMC ' +
        text('ZQXAFTERIMAGE', 100),
    });
    expect(forensicHits(out.bytes, 'ZQXINLINEPIX')).toBe(0);
    expect(out.runsAfter.map((run) => run.text)).toEqual(['ZQXAFTERIMAGE']);
  });

  it('reads /BaseState /OFF: every layer not listed in /ON is hidden', async () => {
    const out = await scrubbed({
      layers: [{ name: 'ZQXBASEA' }, { name: 'ZQXBASEB' }],
      baseOffExcept: [1],
      content: `/OC /L0 BDC ${text('ZQXBASEHIDDEN', 200)} EMC /OC /L1 BDC ${text('ZQXBASESHOWN', 100)} EMC`,
    });
    expect(out.before).toEqual({ count: 1, pages: [1] });
    expect(forensicHits(out.bytes, 'ZQXBASEHIDDEN')).toBe(0);
    expect(out.runsAfter.map((run) => run.text)).toEqual(['ZQXBASESHOWN']);
    // The next text object sets its own font, so the hidden one went whole: no trace of where it stood.
    expect(pageContent(out.saved)).not.toContain('200 Td');
  });

  it('keeps a font set on a hidden layer when visible text after it relies on it', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content:
        '/OC /L0 BDC BT /F1 18 Tf 20 200 Td (ZQXSETSTHEFONT) Tj ET EMC ' +
        'BT 20 100 Td (ZQXUSESTHEFONT) Tj ET',
    });
    expect(forensicHits(out.bytes, 'ZQXSETSTHEFONT')).toBe(0);
    const after = runOf(out.runsAfter, 'ZQXUSESTHEFONT');
    expect(after).toEqual(runOf(out.runsBefore, 'ZQXUSESTHEFONT'));
    expect(after?.size).toBe(18);
  });

  it('removes a hidden span that runs across two parts of the page content', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: [
        '/OC /L0 BDC q BT /F1 12 Tf 20 200 Td (ZQXSPLITHIDDEN) Tj',
        `ET Q EMC ${text('ZQXSPLITSHOWN', 100)}`,
      ],
    });
    expect(forensicHits(out.bytes, 'ZQXSPLITHIDDEN')).toBe(0);
    expect(out.runsAfter.map((run) => run.text)).toEqual(['ZQXSPLITSHOWN']);
  });

  it('reads a hidden span left open at the end of the stream as running to the end', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: `${text('ZQXBEFOREOPEN', 100)} /OC /L0 BDC q ${text('ZQXNEVERCLOSED', 200)} Q`,
    });
    expect(forensicHits(out.bytes, 'ZQXNEVERCLOSED')).toBe(0);
    expect(out.runsAfter.map((run) => run.text)).toEqual(['ZQXBEFOREOPEN']);
  });

  it('removes a hidden span inside an annotation appearance and keeps the annotation', async () => {
    const out = await scrubbed({
      layers: OFF_AND_ON,
      content: text('ZQXPAGEBODY', 100),
      build: (l) => {
        const look = `/OC /L0 BDC ${text('ZQXLOOKHIDDEN', 5)} EMC ${text('ZQXLOOKSHOWN', 15)}`;
        noteOf(l, 'ZQXNOTEKEPT', undefined, formOf(l, look, { L0: groupAt(l, 0) }));
      },
    });
    expect(out.before).toEqual({ count: 1, pages: [1] });
    expect(out.result.pagesChanged).toEqual([1]);
    expect(forensicHits(out.bytes, 'ZQXLOOKHIDDEN')).toBe(0);
    expect(forensicHits(out.bytes, 'ZQXLOOKSHOWN')).toBeGreaterThan(0);
    expect(forensicHits(out.bytes, 'ZQXNOTEKEPT')).toBeGreaterThan(0);
  });

  it('merges a file whose layers are all on: machinery gone, every word kept', async () => {
    const out = await scrubbed({
      layers: [{ name: 'ZQXLAYERONE' }, { name: 'ZQXLAYERTWO' }],
      content: `/OC /L0 BDC ${text('ZQXFIRSTKEPT', 200)} EMC /OC /L1 BDC ${text('ZQXSECONDKEPT', 100)} EMC`,
    });
    expect(out.before).toEqual({ count: 0, pages: [] });
    expect(out.result).toEqual({ layersRemoved: 0, pagesChanged: [1] });
    expect(out.runsAfter).toEqual(out.runsBefore);
    expect(forensicHits(out.bytes, 'ZQXLAYERONE')).toBe(0);
    expect(forensicHits(out.bytes, 'ZQXLAYERTWO')).toBe(0);
    expect(out.saved.catalog.has(PDFName.of('OCProperties'))).toBe(false);
  });
});
