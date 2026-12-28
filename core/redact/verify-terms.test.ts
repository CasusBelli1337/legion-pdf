/**
 * The two counters: a marked term neither the byte scan nor the font-aware
 * reader can count is never a pass, and one the byte scan cannot see is
 * counted through the fonts instead.
 */

import { describe, expect, it } from 'vitest';
import { makeTestPdf } from '@core/ops/test-fixtures';
import { rebuildWithImagePages } from './image-pages';
import { fakePageRaster } from './raster.testkit';
import { verifyRedaction } from './verify';
import type { VerifyTarget } from './verify';

const SECRET = 'SSN 545-45-6789';

function raster(page: number, width = 200, height = 300) {
  const built = fakePageRaster({ crop: { x: 0, y: 0, width, height }, dpi: 72 });
  return { page, png: built.png, widthPx: built.widthPx, heightPx: built.heightPx };
}

describe('the term counters', () => {
  it('never passes a marked term that neither counter could find in the source', async () => {
    const source = await makeTestPdf({ pages: [{ label: SECRET, width: 200, height: 300 }] });
    const rebuilt = await rebuildWithImagePages(source, [raster(1)], {
      needles: [SECRET],
      marksByPage: new Map(),
      keepQuotingComments: false,
    });
    const unseen: VerifyTarget[] = [{ text: SECRET, occurrencesBefore: 0, markedInstances: 1 }];
    const result = await verifyRedaction({
      bytes: rebuilt.bytes,
      targets: unseen,
      pagesRebuilt: [1],
      expectNoTextOnRebuiltPages: true,
      instancesDestroyed: 1,
    });
    expect(result.verified).toBe(false);
    expect(result.survivingStrings).toEqual([SECRET]);
  });

  it('counts a term the byte scan cannot see through the fonts instead', async () => {
    const source = await makeTestPdf({ pages: [{ label: SECRET, width: 200, height: 300 }] });
    const rebuilt = await rebuildWithImagePages(source, [raster(1)], {
      needles: [SECRET],
      marksByPage: new Map(),
      keepQuotingComments: false,
    });
    const drawn: VerifyTarget[] = [
      { text: SECRET, occurrencesBefore: 0, markedInstances: 1, drawnBefore: 1 },
    ];
    const clean = await verifyRedaction({
      bytes: rebuilt.bytes,
      targets: drawn,
      pagesRebuilt: [1],
      expectNoTextOnRebuiltPages: true,
      instancesDestroyed: 1,
    });
    expect(clean.verified).toBe(true);

    const dirty = await verifyRedaction({
      bytes: source,
      targets: drawn,
      pagesRebuilt: [],
      expectNoTextOnRebuiltPages: false,
      instancesDestroyed: 1,
    });
    expect(dirty.survivingStrings).toEqual([SECRET]);
  });
});
