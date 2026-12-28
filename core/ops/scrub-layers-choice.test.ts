/**
 * Red team round 6, R6-H1, through the whole removal with pages drawn: the
 * default ticks leave a print-only layer printing exactly as before; the proof
 * draws the print picture as well as the screen's; and a layer removal whose
 * picture changed is not kept.
 */

import { describe, expect, it } from 'vitest';
import { scrubMetadata } from './scrub';
import { DEFAULT_ON, hiddenFindings } from './scrub-findings';
import { forensicHits } from './scrub-forensics.testkit';
import { layeredPdf, text } from './scrub-layers-fixtures.testkit';
import { loadPdf } from './pdf-io';
import { RenderBook } from './scrub-render-book';
import { difference } from './scrub-render-pixels';
import type { DrawnFor, RenderPort } from './scrub-render-port';
import { nodeRenderPort } from './scrub-render.testkit';
import type { HiddenCheck } from './scrub-text';

const OPTIONS = { clearInfoDict: true, clearXmp: true, removeAttachments: true };

function layered(...layers: Parameters<typeof layeredPdf>[0]['layers']): Promise<Uint8Array> {
  const spans = layers.map(
    (_layer, index) => `/OC /L${index} BDC ${text(`ZQXLAYER${index}`, 200 - 40 * index)} EMC`
  );
  return layeredPdf({ layers, content: `${text('ZQXBODYTEXT', 250)} ${spans.join(' ')}` });
}

const PRINT_ONLY = { name: 'ZQXPRINTNOTES', usage: { view: 'OFF', print: 'ON' } } as const;
const OFF = { name: 'ZQXOFFLAYER', off: true } as const;

/** The real drawing, with a note of which layer pictures were asked for. */
function watching(port: RenderPort = nodeRenderPort): { port: RenderPort; asked: DrawnFor[] } {
  const asked: DrawnFor[] = [];
  return {
    asked,
    port: {
      open: async (bytes) => {
        const file = await port.open(bytes);
        return {
          close: () => file.close(),
          picture: (page, dpi, annotations, layers = 'screen') => {
            asked.push(layers);
            return file.picture(page, dpi, annotations, layers);
          },
        };
      },
    },
  };
}

function checkWith(port: RenderPort): HiddenCheck {
  return { book: new RenderBook(), run: { port } };
}

async function differs(first: Uint8Array, second: Uint8Array, layers: DrawnFor): Promise<boolean> {
  const [one, two] = [await nodeRenderPort.open(first), await nodeRenderPort.open(second)];
  try {
    const found = difference(
      await one.picture(1, 150, 'all', layers),
      await two.picture(1, 150, 'all', layers),
      0,
      []
    );
    return found.count > 0;
  } finally {
    await one.close();
    await two.close();
  }
}

describe('Remove hidden information and a layer that only prints', () => {
  it('offers the layer on its own line, unticked, with a sentence', async () => {
    const { findings } = await hiddenFindings(await loadPdf(await layered(PRINT_ONLY, OFF)));
    const line = findings.find((finding) => finding.category === 'print-layers');
    expect(line).toMatchObject({ count: 1, pages: [1], defaultOn: false });
    expect(line?.note).toMatch(/printed or exported/);
    expect(findings.find((finding) => finding.category === 'hidden-layers')).toMatchObject({
      count: 1,
      defaultOn: true,
    });
    expect(DEFAULT_ON.has('print-layers')).toBe(false);
    expect(DEFAULT_ON.has('screen-layers')).toBe(false);
  });

  it('draws the print-only layer in the print picture and not in the screen picture', async () => {
    const withLayer = await layered(PRINT_ONLY);
    const without = await layeredPdf({ layers: [PRINT_ONLY], content: text('ZQXBODYTEXT', 250) });
    expect(await differs(withLayer, without, 'screen')).toBe(false);
    expect(await differs(withLayer, without, 'print')).toBe(true);
  });

  it('with the default ticks removes the hidden layer and prints the same as before', async () => {
    const bytes = await layered(PRINT_ONLY, OFF);
    const watch = watching();
    const result = await scrubMetadata(bytes, OPTIONS, checkWith(watch.port));
    expect(forensicHits(result.bytes, 'ZQXLAYER1')).toBe(0);
    expect(forensicHits(result.bytes, 'ZQXLAYER0')).toBeGreaterThan(0);
    expect(await differs(bytes, result.bytes, 'print')).toBe(false);
    expect(await differs(bytes, result.bytes, 'screen')).toBe(false);
    expect(watch.asked).toContain('print');
    expect(result.detail.clearedFields).toContain('Hidden layers and what was on them (1)');
    expect(result.detail.reported.join(' ')).toMatch(
      /1 layer on page 1 does not show on screen but will show when the document is printed/
    );
  });

  it('removes the print-only layer when its line is ticked, and says so', async () => {
    const bytes = await layered(PRINT_ONLY, OFF);
    const remove = [...DEFAULT_ON, 'print-layers' as const];
    const result = await scrubMetadata(bytes, { ...OPTIONS, remove }, checkWith(nodeRenderPort));
    expect(forensicHits(result.bytes, 'ZQXLAYER0')).toBe(0);
    expect(forensicHits(result.bytes, 'ZQXPRINTNOTES')).toBe(0);
    expect(result.detail.clearedFields).toContain(
      'Layers that showed only when printed, and what was on them (1)'
    );
    expect(await differs(bytes, result.bytes, 'screen')).toBe(false);
    expect(await differs(bytes, result.bytes, 'print')).toBe(true);
  });

  it('does not keep a layer removal that changed a picture: the layers stay and it is said', async () => {
    // The second file opened at proof size is the "after": its print picture gains a dot.
    let opened = 0;
    const lying: RenderPort = {
      open: async (bytes) => {
        const file = await nodeRenderPort.open(bytes);
        opened += 1;
        const after = opened % 2 === 0;
        return {
          close: () => file.close(),
          picture: async (page, dpi, annotations, layers) => {
            const picture = await file.picture(page, dpi, annotations, layers);
            if (after && dpi >= 300 && layers === 'print') picture.samples.fill(0, 0, 200);
            return picture;
          },
        };
      },
    };
    const bytes = await layered(OFF);
    const result = await scrubMetadata(bytes, OPTIONS, checkWith(lying));
    expect(forensicHits(result.bytes, 'ZQXLAYER0')).toBeGreaterThan(0);
    expect(result.detail.clearedFields.join(' ')).not.toMatch(/layers/i);
    expect(result.detail.couldNotCheck).toContain(
      'Removing the layers changed how page 1 looks on screen or in print, so no layers were ' +
        'removed. Use Redact on what should not be in the file.'
    );
  });

  it('draws one picture, the screen, for a file without layers', async () => {
    const watch = watching();
    const plain = await layeredPdf({
      layers: [],
      content: `${text('ZQXBODYTEXT', 250)} 1 g ${text('ZQXWHITE', 100)}`,
    });
    const result = await scrubMetadata(plain, OPTIONS, checkWith(watch.port));
    expect(forensicHits(result.bytes, 'ZQXWHITE')).toBe(0);
    expect(new Set(watch.asked)).toEqual(new Set(['screen']));
  });
});
