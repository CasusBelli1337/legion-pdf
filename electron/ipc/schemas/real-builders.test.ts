/**
 * The strict schemas must never refuse what the app itself builds. These feed
 * objects made by the REAL builders (not hand-written fixtures) through the
 * schemas, so a field a builder adds later fails here and not in the attorney's
 * hands as a refused Word export or redaction report.
 */

import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { makeTextPdf } from '@core/edit/edit-testkit';
import { inspectTextAt } from '@core/edit/inspect-text';
import { verifyRedaction } from '@core/redact/verify';
import type { PageLayout, RedactionBox, TextMatch } from '@shared/types';
import { parseArgs } from './index';
import { DOC, REQUEST } from './valid-requests.testkit';

const OPS = { save: 1, restore: 2, transform: 3, showText: 4, paintImageXObject: 5 };

/**
 * The renderer's builders belong to the web TypeScript project, which this
 * (node) project may not list, so they are loaded by a path held in a variable
 * and described here by the shared types they are declared to return.
 */
const RENDERER = '../../../src';

interface LayoutModule {
  extractPageLayout(page: unknown, input: unknown): Promise<PageLayout>;
}

interface MarksModule {
  marksFromMatch(match: TextMatch, nextId: (line: number) => string): RedactionBox[];
}

async function renderer<T>(file: string): Promise<T> {
  return (await import(/* @vite-ignore */ `${RENDERER}/${file}`)) as T;
}

function pageWithWordsAndPicture(): unknown {
  const store = { has: () => true, get: () => ({ width: 10, height: 10 }) };
  return {
    view: [0, 0, 612, 792],
    rotate: 0,
    getTextContent: () =>
      Promise.resolve({
        items: [
          {
            str: 'RETURN SERVICE',
            transform: [8, 0, 0, 8, 108, 633],
            width: 70,
            height: 8,
            fontName: 'g_d0_f1',
          },
        ],
        styles: {},
      }),
    getOperatorList: () =>
      Promise.resolve({
        fnArray: [OPS.transform, OPS.paintImageXObject],
        argsArray: [
          [612, 0, 0, 792, 0, 0],
          ['img_p0_1', 10, 10],
        ],
      }),
    commonObjs: store,
    objs: store,
  };
}

async function proseBytes(): Promise<Uint8Array> {
  return makeTextPdf({
    width: 400,
    height: 400,
    lines: [
      { text: 'The parties agree that the closing date is', x: 60, y: 300 },
      { text: 'March 3, 2026 unless extended.', x: 60, y: 286 },
    ],
  });
}

describe('objects the app builds pass their own schemas', () => {
  it('a page layout from the renderer extractor', async () => {
    const { extractPageLayout } = await renderer<LayoutModule>('lib/layout/extract-page-layout');
    const layout = await extractPageLayout(pageWithWordsAndPicture(), {
      page: 1,
      ops: OPS,
      roles: new Map(),
      printedPageNumber: null,
      rasterize: () => Promise.resolve({ png: new Uint8Array([1]), widthPx: 10, heightPx: 10 }),
    });
    expect(layout.runs.length).toBeGreaterThan(0);
    expect(layout.images.length).toBeGreaterThan(0);
    expect(() => parseArgs('layout:response', [{ requestId: REQUEST, layout }])).not.toThrow();
  });

  it('a paragraph from edit:inspect, handed back on edit:replaceText', async () => {
    const document = await PDFDocument.load(await proseBytes(), { updateMetadata: false });
    const block = await inspectTextAt(document, { page: 1, at: { x: 100, y: 290 } });
    if (block === null) throw new Error('The fixture paragraph was not found.');
    const request = [DOC, { page: block.page, block, text: 'New text', dryRun: true }];
    expect(() => parseArgs('edit:replaceText', request)).not.toThrow();
  });

  it('a redaction receipt from the verifier, handed back on redact:saveReport', async () => {
    const receipt = await verifyRedaction({
      bytes: await proseBytes(),
      targets: [],
      pagesRebuilt: [1],
      expectNoTextOnRebuiltPages: false,
      instancesDestroyed: 0,
    });
    const request = [
      {
        docId: DOC,
        sourceFileName: 'Lease.pdf',
        receipt: { ...receipt, docId: DOC },
        includeTerms: true,
      },
    ];
    expect(() => parseArgs('redact:saveReport', request)).not.toThrow();
  });

  it('redaction marks made from a search hit', async () => {
    const { marksFromMatch } = await renderer<MarksModule>('features/redact/mark-geometry');
    const quads = [{ x: 60, y: 296, width: 90, height: 12 }];
    const boxes = marksFromMatch(
      { page: 1, text: 'closing date', index: 0, quads },
      (line) => `mark-${line}`
    );
    expect(boxes.length).toBeGreaterThan(0);
    const made = { revision: 0, page: 1 };
    const request = [
      DOC,
      {
        boxes: boxes.map((box) => ({ ...box, made })),
        dpi: 300,
        reOcr: true,
        verifyStrings: ['closing date'],
        revision: 0,
      },
    ];
    expect(() => parseArgs('redact:apply', request)).not.toThrow();
  });
});
