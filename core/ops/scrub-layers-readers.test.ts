/**
 * Red team round 6, R6-H1: a layer that is off on screen but set to print was
 * counted as hidden, ticked by default and removed – on paper it would have
 * appeared. A layer is hidden only when no reading of the file shows it.
 */

import { describe, expect, it } from 'vitest';
import { PDFDict, PDFName, type PDFDocument } from 'pdf-lib';
import { loadPdf } from './pdf-io';
import { forensicHits } from './scrub-forensics.testkit';
import { hiddenLayers, type LayerKind } from './scrub-layers';
import {
  layeredPdf,
  pageContent,
  scrubbed,
  text,
  type LayerUsage,
} from './scrub-layers-fixtures.testkit';

const VISIBLE = text('ZQXBODYTEXT', 250);

function onLayer(index: number, marker: string, y: number): string {
  return `/OC /L${index} BDC ${text(marker, y)} EMC`;
}

function oneLayer(usage: LayerUsage | undefined, off: boolean, autoStates = false) {
  return {
    layers: [{ name: 'ZQXLAYERNAME', off, ...(usage === undefined ? {} : { usage }) }],
    content: `${VISIBLE} ${onLayer(0, 'ZQXONLAYER', 200)}`,
    autoStates,
  };
}

/** The first listed layer's usage, as the saved file states it. */
function usageText(saved: PDFDocument): string {
  const properties = saved.catalog.lookup(PDFName.of('OCProperties'), PDFDict);
  const groups = String(properties.lookup(PDFName.of('OCGs')));
  const [first] = saved.context
    .enumerateIndirectObjects()
    .filter(([ref]) => groups.includes(`${ref.objectNumber} 0 R`));
  return first?.[1].toString() ?? '';
}

const ONLY = (kind: LayerKind): ReadonlySet<LayerKind> => new Set([kind]);

describe('layers that show somewhere are not hidden layers', () => {
  it('keeps a layer that is off on screen and on for print, and counts it apart', async () => {
    const out = await scrubbed(oneLayer({ view: 'OFF', print: 'ON' }, false));
    expect(out.layers).toEqual({
      count: 0,
      pages: [],
      printOnly: { count: 1, pages: [1] },
      screenOnly: { count: 0, pages: [] },
    });
    expect(out.removal.removed).toEqual({ hidden: 0, elsewhere: 0, 'screen-only': 0 });
    // Still a working layer: same span, same group, same print state.
    expect(pageContent(out.saved)).toContain('/OC /L0 BDC');
    expect(pageContent(out.saved)).toContain('ZQXONLAYER');
    const properties = out.saved.catalog.lookup(PDFName.of('OCProperties'), PDFDict);
    expect(String(properties.lookup(PDFName.of('OCGs')))).toMatch(/^\[ \d+ 0 R \]$/);
    expect(usageText(out.saved)).toContain('/PrintState /ON');
    expect(hiddenLayers(out.saved).printOnly).toEqual({ count: 1, pages: [1] });
  });

  it.each([
    ['off by default, usage says print', { print: 'ON' }, true, true],
    ['off by default, usage says export', { export: 'ON' }, true, false],
    ['off by default, usage says view (a standard reader shows it)', { view: 'ON' }, true, true],
    [
      'on by default, off for view only (a reader ignoring usage shows it)',
      { view: 'OFF' },
      false,
      false,
    ],
    [
      'on by default, off for view, print and export alike',
      { view: 'OFF', print: 'OFF', export: 'OFF' },
      false,
      true,
    ],
  ] as const)('%s: not removed by default', async (_name, usage, off, autoStates) => {
    const out = await scrubbed(oneLayer(usage, off, autoStates));
    expect(out.layers.count).toBe(0);
    expect(out.layers.printOnly).toEqual({ count: 1, pages: [1] });
    expect(pageContent(out.saved)).toContain('ZQXONLAYER');
  });

  it('still removes a layer that every reading leaves off', async () => {
    const out = await scrubbed(oneLayer({ view: 'OFF', print: 'OFF', export: 'OFF' }, true, true));
    expect(out.layers).toMatchObject({ count: 1, pages: [1], printOnly: { count: 0 } });
    expect(out.removal.removed.hidden).toBe(1);
    expect(forensicHits(out.bytes, 'ZQXONLAYER')).toBe(0);
    expect(out.saved.catalog.has(PDFName.of('OCProperties'))).toBe(false);
  });

  it('removes the print-only layer when the attorney ticks it, and only then', async () => {
    const out = await scrubbed(oneLayer({ view: 'OFF', print: 'ON' }, false), ONLY('elsewhere'));
    expect(out.removal.removed).toEqual({ hidden: 0, elsewhere: 1, 'screen-only': 0 });
    expect(forensicHits(out.bytes, 'ZQXONLAYER')).toBe(0);
    expect(forensicHits(out.bytes, 'ZQXLAYERNAME')).toBe(0);
    expect(pageContent(out.saved)).toContain('ZQXBODYTEXT');
  });

  it('names content that shows on screen but is set not to print, and leaves it a layer', async () => {
    const out = await scrubbed(oneLayer({ print: 'OFF' }, false));
    expect(out.layers).toMatchObject({
      count: 0,
      printOnly: { count: 0 },
      screenOnly: { count: 1, pages: [1] },
    });
    // Merging it into the page would make it print.
    expect(pageContent(out.saved)).toContain('/OC /L0 BDC');
    expect(usageText(out.saved)).toContain('/PrintState /OFF');
  });

  it('removes the hidden layer and keeps the print-only one working beside it', async () => {
    const out = await scrubbed({
      layers: [
        { name: 'ZQXGONENAME', off: true },
        { name: 'ZQXPRINTNAME', usage: { view: 'OFF', print: 'ON' } },
        { name: 'ZQXPLAINNAME' },
      ],
      content: [
        VISIBLE,
        onLayer(0, 'ZQXGONETEXT', 200),
        onLayer(1, 'ZQXPRINTTEXT', 150),
        onLayer(2, 'ZQXPLAINTEXT', 100),
      ].join(' '),
    });
    expect(out.layers).toMatchObject({ count: 1, printOnly: { count: 1, pages: [1] } });
    expect(forensicHits(out.bytes, 'ZQXGONETEXT')).toBe(0);
    expect(forensicHits(out.bytes, 'ZQXGONENAME')).toBe(0);
    // The always-visible layer is merged into the page and its machinery goes.
    expect(forensicHits(out.bytes, 'ZQXPLAINNAME')).toBe(0);
    const content = pageContent(out.saved);
    expect(content).toContain('ZQXPLAINTEXT');
    expect(content).not.toContain('/OC /L2 BDC');
    expect(content).toContain('/OC /L1 BDC');
    expect(forensicHits(out.bytes, 'ZQXPRINTNAME')).toBeGreaterThan(0);
    const after = hiddenLayers(out.saved);
    expect(after).toMatchObject({ count: 0, printOnly: { count: 1, pages: [1] } });
  });

  it('reads the red team file: print-only notes are not a hidden layer', async () => {
    // Shaped like evidence-r6 page 15: on by default, /View OFF, /Print ON, with /AS rules.
    const bytes = await layeredPdf(oneLayer({ view: 'OFF', print: 'ON' }, false, true));
    const found = hiddenLayers(await loadPdf(bytes));
    expect(found.count).toBe(0);
    expect(found.printOnly.count).toBe(1);
  });
});
