import { describe, expect, it, vi } from 'vitest';
import { bookOf, carryBook } from '@core/ops/scrub-render-book';
import { RenderCancelledError, throwIfCancelled } from '@core/ops/scrub-render-port';
import { makePng } from '@core/ocr/png-fixture.testkit';
import { rawPage, textAt } from '@core/ops/scrub-text-raw.testkit';
import {
  HiddenRender,
  QUICK_CHECK_NOTE,
  isCancelled,
  lookBeforeExport,
  quickCheckNote,
  type HiddenRenderDeps,
} from './hidden-render';

function deps(): HiddenRenderDeps & { closed: string[]; reports: string[] } {
  const closed: string[] = [];
  const reports: string[] = [];
  return {
    closed,
    reports,
    adopt: vi.fn(async () => ({ id: 'drawn-1' })),
    close: (docId) => closed.push(docId),
    requestRaster: vi.fn(async (request) => ({
      requestId: 'r',
      png: makePng({ width: 4, height: 2, channels: 4, paint: () => [255, 255, 255, 255] }),
      widthPx: 4,
      heightPx: 2,
      ...(request.page === 9 ? { png: null } : {}),
    })),
    report: (docId, phase, current, total) => reports.push(`${docId} ${phase} ${current}/${total}`),
  };
}

describe('the render test’s way to a canvas', () => {
  it('draws a file through the raster bridge without a tab, and drops it afterwards', async () => {
    const wired = deps();
    const hidden = new HiddenRender(wired);
    const bytes = new Uint8Array([1, 2, 3]);
    const picture = await hidden.with('doc-1', bytes, async (check) => {
      const file = await check.run?.port.open(new Uint8Array([9]));
      const drawn = await file?.picture(2, 150, 'none');
      await file?.close();
      return drawn;
    });
    expect(wired.adopt).toHaveBeenCalledWith(new Uint8Array([9]), 'render-test.pdf');
    expect(wired.requestRaster).toHaveBeenCalledWith({
      docId: 'drawn-1',
      page: 2,
      dpi: 150,
      annotations: 'none',
      layers: 'screen',
    });
    expect(picture).toMatchObject({ widthPx: 4, heightPx: 2, channels: 4 });
    expect(wired.closed).toEqual(['drawn-1']);
  });

  it('refuses an empty picture rather than compare it', async () => {
    const hidden = new HiddenRender(deps());
    await expect(
      hidden.with('doc-1', new Uint8Array([1]), async (check) => {
        const file = await check.run?.port.open(new Uint8Array([9]));
        return file?.picture(9, 150, 'none');
      })
    ).rejects.toThrow('Page 9 could not be drawn.');
  });

  it('reports progress against the document being checked', async () => {
    const wired = deps();
    await new HiddenRender(wired).with('doc-1', new Uint8Array([1]), async (check) => {
      check.run?.onProgress?.(12, 65, 'Checking pages by drawing them');
    });
    expect(wired.reports).toEqual(['doc-1 Checking pages by drawing them 12/65']);
  });

  it('Cancel aborts the run on that document, and only that one', async () => {
    const hidden = new HiddenRender(deps());
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => (release = resolve));
    const run = hidden.with('doc-1', new Uint8Array([1]), async (check) => {
      await waiting;
      if (check.run !== undefined) throwIfCancelled(check.run);
      return 'finished';
    });
    hidden.cancel('doc-2');
    hidden.cancel('doc-1');
    release();
    const failure = await run.catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RenderCancelledError);
    expect(isCancelled(failure)).toBe(true);
  });
});

describe('one book per document', () => {
  it('gives the same book for the same bytes, and carries it to a document’s new bytes', async () => {
    const bytes = new Uint8Array([1]);
    const next = new Uint8Array([2]);
    const seen = await new HiddenRender(deps()).with('doc-1', bytes, async (check) => check.book);
    expect(seen).toBe(bookOf(bytes));
    expect(bookOf(next)).not.toBe(seen);
    carryBook(bytes, next);
    expect(bookOf(next)).toBe(seen);
  });
});

describe('the look before an export', () => {
  const quiet = (): void => undefined;
  const page = (): Promise<Uint8Array> => rawPage(textAt('ZQXEXPORTASHFORD'));

  it('runs unasked on a short document, after which the export is not "the quick way"', async () => {
    const bytes = await page();
    const wired = deps();
    expect(quickCheckNote(bytes)).toBe(QUICK_CHECK_NOTE);
    await lookBeforeExport(new HiddenRender(wired), 'doc-1', bytes, 1, quiet);
    expect(wired.requestRaster).toHaveBeenCalled();
    expect(bookOf(bytes).thorough).toBe(true);
    expect(quickCheckNote(bytes)).toBeNull();
  });

  it('is not repeated for bytes already looked at', async () => {
    const bytes = await page();
    await lookBeforeExport(new HiddenRender(deps()), 'doc-1', bytes, 1, quiet);
    const again = deps();
    await lookBeforeExport(new HiddenRender(again), 'doc-1', bytes, 1, quiet);
    expect(again.adopt).not.toHaveBeenCalled();
  });

  it('is left to the attorney on a long document, and the receipt says so', async () => {
    const bytes = await page();
    const wired = deps();
    await lookBeforeExport(new HiddenRender(wired), 'doc-1', bytes, 101, quiet);
    expect(wired.adopt).not.toHaveBeenCalled();
    expect(quickCheckNote(bytes)).toBe(
      'Hidden text was checked the quick way. For a thorough check, run Remove hidden information first.'
    );
  });

  it('does not stop the export when the look itself fails', async () => {
    const broken = new Uint8Array([1, 2, 3]);
    await expect(
      lookBeforeExport(new HiddenRender(deps()), 'doc-1', broken, 1, quiet)
    ).resolves.toBeUndefined();
    expect(quickCheckNote(broken)).toBe(QUICK_CHECK_NOTE);
  });

  it('is no longer "thorough" once a removal has rewritten the document', async () => {
    const bytes = await page();
    await lookBeforeExport(new HiddenRender(deps()), 'doc-1', bytes, 1, quiet);
    const cleaned = new Uint8Array(bytes);
    carryBook(bytes, cleaned);
    expect(quickCheckNote(cleaned)).toBe(QUICK_CHECK_NOTE);
  });
});
