import { PDFDocument } from 'pdf-lib';
import { afterAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makePng } from '@core/ocr/png-fixture.testkit';
import { burnRects } from '@core/redact';
import type { BurnedPage, PixelRect } from '@core/redact';
import { readBurnedPages } from './burned-pages';
import type { BurnedPageDeps } from './burned-pages';

const SIDE = 100;
const EDGE_TO_EDGE: PixelRect = { x: 0, y: 0, width: SIDE, height: SIDE };
const ONE_WORD: PixelRect = { x: 10, y: 10, width: 20, height: 10 };
const workspaces: string[] = [];

function burnedPage(page: number, bar: PixelRect): BurnedPage {
  const png = makePng({
    width: SIDE,
    height: SIDE,
    channels: 4,
    paint: (_x, y) => (y > 50 && y < 60 ? [0, 0, 0, 255] : [255, 255, 255, 255]),
  });
  return { ...burnRects(png, [bar]), page, bars: [bar] };
}

const word = (text: string, box: string): string =>
  `<span class='ocrx_word' title='bbox ${box}; x_wconf 90'>${text}</span>`;
const hocr = (words: string): string =>
  `<div class='ocr_page' title='bbox 0 0 ${SIDE} ${SIDE}'>${words}</div>`;

async function depsReading(words: Record<number, string>): Promise<BurnedPageDeps> {
  const tempRoot = await mkdtemp(join(tmpdir(), 'librarius-blank-'));
  workspaces.push(tempRoot);
  return {
    tempRoot,
    emitProgress: () => undefined,
    locate: () => ({ command: 'tesseract', source: 'path', tessdataPrefix: null }),
    languagesAt: () => ['eng'],
    measureMachine: () => Promise.resolve({ cores: 2, freeMemBytes: 8 * 2 ** 30, idleFraction: 1 }),
    runHocr: ({ imagePath }) => {
      const page = Number(/page-(\d+)\.png$/.exec(imagePath)?.[1]);
      return Promise.resolve(hocr(words[page] ?? ''));
    },
  };
}

async function requestFor(burned: BurnedPage[]) {
  const document = await PDFDocument.create();
  for (const _page of burned) document.addPage([SIDE, SIDE]);
  return { docId: 'doc', bytes: await document.save(), burned, dpi: 72 };
}

afterAll(async () => {
  for (const workspace of workspaces) await rm(workspace, { recursive: true, force: true });
});

describe('redacted pages with nothing left to read', () => {
  it('names the page blacked out end to end, and still reads the others', async () => {
    const burned = [burnedPage(1, ONE_WORD), burnedPage(2, EDGE_TO_EDGE)];
    const deps = await depsReading({ 1: word('harvest', '10 50 60 62') });

    const { pagesWithoutWords } = await readBurnedPages(deps, await requestFor(burned));

    expect(pagesWithoutWords).toEqual([2]);
  });

  it('never writes a word reported on top of a bar, whatever recognition says', async () => {
    const deps = await depsReading({
      1: word('PLUMSTONE', '8 8 32 22') + word('harvest', '10 50 60 62'),
    });
    const request = await requestFor([burnedPage(1, ONE_WORD)]);

    const { bytes } = await readBurnedPages(deps, request);

    const { extractAllText } = await import('@core/ocr/pdfjs-extract.testkit');
    const [text = ''] = await extractAllText(bytes, 1);
    expect(text).toContain('harvest');
    expect(text).not.toContain('PLUMSTONE');
  });
});
