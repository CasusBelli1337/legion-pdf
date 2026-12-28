import { describe, expect, it } from 'vitest';
import { PDFName, type PDFRef } from 'pdf-lib';
import { loadPdf, savePdf } from './pdf-io';
import { rawPage, textAt, type RawKit, type StreamEntries } from './scrub-text-raw.testkit';
import { unseenGlyphs, type UnseenGlyphs } from './scrub-text-unseen';

const NOTHING_FOUND = { page: 1, boxes: [], runs: 0, doubtful: [], doubtRuns: 0 };

async function unseenOf(bytes: Uint8Array): Promise<UnseenGlyphs[]> {
  return unseenGlyphs(await loadPdf(bytes));
}

/** The first page's entry: every fixture here is one page. */
async function firstPage(bytes: Uint8Array): Promise<UnseenGlyphs> {
  const [page] = await unseenOf(bytes);
  if (page === undefined) throw new Error('The fixture has no pages.');
  return page;
}

/** One layer named by the page as `/Notes`, listed by the catalog; `config` is its /D entry. */
function layer(kit: RawKit, config: (group: PDFRef) => StreamEntries, usage = {}): void {
  const { context } = kit;
  const group = context.register(context.obj({ Type: 'OCG', Name: 'Notes', ...usage }));
  kit.resource('Properties', 'Notes', group);
  kit.document.catalog.set(
    PDFName.of('OCProperties'),
    context.obj({ OCGs: [group], D: context.obj(config(group)) })
  );
}

const ON_LAYER = (marker: string): string => `/OC /Notes BDC\n${textAt(marker)}\nEMC`;

describe('unseen glyphs – the export rule', () => {
  it('lists every glyph of text in the colour of the page, and none of the visible text', async () => {
    const marker = 'ZQXUNSEENYELLOWASHFORD';
    const content = `1 1 0.6 rg 0 0 612 792 re f\n${textAt(marker, { pre: '1 1 0.6 rg' })}`;
    const page = await firstPage(await rawPage(content));
    expect(page).toMatchObject({ page: 1, runs: 1, unreadable: false });
    expect(page.boxes).toHaveLength(marker.length);
    // Every box is on the marker's line, none on the kept line near the top of the page.
    expect(page.boxes.every((box) => box.y > 590 && box.y + box.height < 615)).toBe(true);
    expect(page.boxes[0]?.x).toBeCloseTo(72, 6);
  });

  it('lists text off the page, clipped away, and under a box', async () => {
    const offPage = await firstPage(await rawPage(textAt('ZQXOFFPAGEASHFORD', { x: 900 })));
    expect(offPage.runs).toBe(1);
    const clipped = await firstPage(
      await rawPage(`q 0 0 10 10 re W n\n${textAt('ZQXCLIPASHFORD')}\nQ`)
    );
    expect(clipped.runs).toBe(1);
    const covered = await firstPage(
      await rawPage(`${textAt('ZQXBOXASHFORD')}\n0 g 60 590 500 30 re f`)
    );
    expect(covered.runs).toBe(1);
  });

  it('lists nothing on a page of plainly visible text', async () => {
    const page = await firstPage(await rawPage(textAt('ZQXPLAINASHFORD')));
    expect(page).toEqual({ ...NOTHING_FOUND, unreadable: false });
  });

  it("does not list a scan's text-recognition layer", async () => {
    const content = `q 612 0 0 792 0 0 cm /Scan Do Q\n${textAt('ZQXRECOGNISEDASHFORD', { pre: '3 Tr' })}`;
    const bytes = await rawPage(content, (kit) => {
      const entries = {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 2,
        Height: 2,
        ColorSpace: 'DeviceGray',
        BitsPerComponent: 8,
      };
      kit.resource('XObject', 'Scan', kit.stream(new Uint8Array(4).fill(200), entries));
    });
    expect((await firstPage(bytes)).runs).toBe(0);
  });

  it('lists text it could not judge apart, as doubtful, and not as unseen', async () => {
    const marker = 'ZQXMOSTLYASHFORD';
    const page = await firstPage(await rawPage(`${textAt(marker)}\n0 g 60 590 500 15 re f`));
    expect(page).toMatchObject({ runs: 0, boxes: [], doubtRuns: 1 });
    expect(page.doubtful).toHaveLength(marker.length);
    expect(page.doubtful[0]?.x).toBeCloseTo(72, 6);
  });

  it('lists text on a switched-off layer as unseen only, whatever else is doubtful about it', async () => {
    const content = `/OC /Notes BDC\n${textAt('ZQXLAYERDOUBTASHFORD')}\nEMC\n0 g 60 590 500 15 re f`;
    const bytes = await rawPage(content, (kit) => layer(kit, (group) => ({ OFF: [group] })));
    expect(await firstPage(bytes)).toMatchObject({ runs: 1, doubtRuns: 0, doubtful: [] });
  });

  it('lists text on a layer that is switched off', async () => {
    const marker = 'ZQXLAYEROFFASHFORD';
    const bytes = await rawPage(ON_LAYER(marker), (kit) =>
      layer(kit, (group) => ({ OFF: [group] }))
    );
    const page = await firstPage(bytes);
    expect(page.runs).toBe(1);
    expect(page.boxes).toHaveLength(marker.length);
  });

  it('lists text on a layer its own usage hides on screen', async () => {
    const usage = { Usage: { View: { ViewState: 'OFF' }, Print: { PrintState: 'ON' } } };
    const bytes = await rawPage(ON_LAYER('ZQXPRINTONLYASHFORD'), (kit) =>
      layer(kit, (group) => ({ Order: [group] }), usage)
    );
    expect((await firstPage(bytes)).runs).toBe(1);
  });

  it('does not list text on a layer that is switched on', async () => {
    const bytes = await rawPage(ON_LAYER('ZQXLAYERONASHFORD'), (kit) =>
      layer(kit, (group) => ({ Order: [group] }))
    );
    expect((await firstPage(bytes)).runs).toBe(0);
  });

  it('lists hidden text inside a reusable graphic, not the visible text beside it', async () => {
    const hidden = 'ZQXFORMWHITEASHFORD';
    const inside = [
      `1 g BT /F1 12 Tf 0 20 Td (${hidden}) Tj ET`,
      '0 g BT /F1 12 Tf 0 4 Td (Perrin Vale letterhead) Tj ET',
    ].join('\n');
    const bytes = await rawPage('q 1 0 0 1 72 500 cm /Fx Do Q', (kit) => {
      const font = kit.resources.get(PDFName.of('Font'));
      const form = kit.stream(inside, {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: kit.context.obj([0, 0, 400, 40]),
        Resources: kit.context.obj({ Font: font ?? null }),
      });
      kit.resource('XObject', 'Fx', form);
    });
    const page = await firstPage(bytes);
    expect(page.runs).toBe(1);
    expect(page.boxes).toHaveLength(hidden.length);
    // Placed on the page, not in the form's own space.
    expect(page.boxes[0]?.x).toBeCloseTo(72, 6);
    expect(page.boxes[0]?.y).toBeGreaterThan(500);
  });

  it('marks a page it could not read, and lists nothing on it', async () => {
    const bytes = await rawPage(`${textAt('ZQXUNREADASHFORD', { pre: '1 g' })}\n/Missing Do`);
    expect(await firstPage(bytes)).toEqual({ ...NOTHING_FOUND, unreadable: true });
  });

  it('changes nothing', async () => {
    const bytes = await rawPage(textAt('ZQXREADONLYASHFORD', { pre: '1 g' }));
    const document = await loadPdf(bytes);
    const before = await savePdf(document);
    await unseenGlyphs(document);
    expect(Buffer.from(await savePdf(document)).equals(Buffer.from(before))).toBe(true);
  });
});
