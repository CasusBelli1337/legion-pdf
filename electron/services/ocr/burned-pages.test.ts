/**
 * Reading a redaction back, end to end against the real Tesseract: two
 * fictional pages with marks in every awkward position (ten-marks.testkit.ts).
 * poppler stands in for the renderer's canvas, as in tesseract-e2e.test.ts.
 */

import { applyWithFixture as applyRedactions } from '@core/redact/raster.testkit';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PDFRawStream } from 'pdf-lib';
import { PDFDict, PDFName, PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RedactApplyOptions } from '@shared/types';
import { parseHocr } from '@core/ocr';
import { nodeRenderPort } from '@core/ops/scrub-render.testkit';
import {
  countEachOccurrence,
  decodePng,
  pdfRectToPixels,
  toOpaqueRgb,
  verifyRedaction,
} from '@core/redact';
import type { PixelRect, RedactionOutcome } from '@core/redact';
import { tenMarks } from '@core/redact/ten-marks.testkit';
import type { TenMarks } from '@core/redact/ten-marks.testkit';
import { readBurnedPages } from './burned-pages';
import type { BurnedPageDeps, ReadBack } from './burned-pages';
import { runTesseractHocr } from './tesseract-cli';
import { resolveTesseract } from './tesseract-binary';

const DPI = 300;
const LETTER = { x: 0, y: 0, width: 612, height: 792 };
const WIDTH_PX = 2550;
const HEIGHT_PX = 3300;

const TESSERACT = resolveTesseract({
  platform: process.platform,
  isPackaged: false,
  resourcesPath: join(process.cwd(), 'resources'),
  appRoot: process.cwd(),
  envPath: process.env.LIBRARIUS_TESSERACT_PATH,
  exists: existsSync,
});

const answers = (command: string, args: string[]): boolean => {
  const probe = spawnSync(command, args, { encoding: 'utf8' });
  // Older popplers answer -v with 99: only a program that cannot start is absent.
  return probe.error === undefined && (probe.status === 0 || probe.status === 99);
};
const TOOLS_PRESENT = answers(TESSERACT.command, ['--version']) && answers('pdftoppm', ['-v']);

let workspace = '';
let marked: TenMarks;
let outcome: RedactionOutcome;
let readBack: ReadBack;
/** What Tesseract was really shown, by page, and what it reported. */
const shown = new Map<number, Uint8Array>();
const hocrOf = new Map<number, string>();

function run(command: string, args: string[]): Buffer {
  const result = spawnSync(command, args, { maxBuffer: 1 << 28 });
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr.toString()}`);
  return result.stdout;
}

function optionsFor({ marks }: TenMarks): RedactApplyOptions {
  const boxes = marks.map(({ page, rect, text }, index) => ({
    id: String(index),
    page,
    rect,
    ...(text === undefined ? {} : { sourceMatch: { page, text, index, quads: [rect] } }),
  }));
  return { boxes, dpi: DPI, reOcr: true, verifyStrings: [] };
}

async function photograph(source: string, page: number) {
  const out = join(workspace, `page-${page}`);
  run('pdftoppm', [
    '-r',
    `${DPI}`,
    '-png',
    '-f',
    `${page}`,
    '-l',
    `${page}`,
    '-singlefile',
    source,
    out,
  ]);
  const png = new Uint8Array(await readFile(`${out}.png`));
  return { png, widthPx: WIDTH_PX, heightPx: HEIGHT_PX };
}

const deps: BurnedPageDeps = {
  emitProgress: () => undefined,
  locate: () => TESSERACT,
  measureMachine: () => Promise.resolve({ cores: 2, freeMemBytes: 8 * 2 ** 30, idleFraction: 1 }),
  runHocr: async (request) => {
    const page = Number(/page-(\d+)\.png$/.exec(request.imagePath)?.[1]);
    shown.set(page, new Uint8Array(await readFile(request.imagePath)));
    const hocr = await runTesseractHocr(request);
    hocrOf.set(page, hocr);
    return hocr;
  },
};

const barsOn = (page: number): readonly PixelRect[] =>
  outcome.burned.find((burned) => burned.page === page)?.bars ?? [];

/** The picture streams of every page, exactly as they sit in the file. */
async function picturesIn(bytes: Uint8Array): Promise<Uint8Array[]> {
  const document = await PDFDocument.load(bytes);
  return document.getPages().flatMap((page) => {
    const pictures = page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
    return (pictures?.keys() ?? []).map((key) =>
      (pictures?.lookup(key) as PDFRawStream).getContents()
    );
  });
}

interface FoundWord {
  text: string;
  box: PixelRect;
}

/** Every word poppler finds on a page of the finished file, in raster pixels. */
async function wordsOf(bytes: Uint8Array, page: number): Promise<FoundWord[]> {
  const file = join(workspace, 'finished.pdf');
  await writeFile(file, bytes);
  const html = run('pdftotext', ['-bbox', '-f', `${page}`, '-l', `${page}`, file, '-']).toString();
  const WORD =
    /<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">([^<]*)</g;
  const px = DPI / 72;
  return [...html.matchAll(WORD)].map(([, x0, y0, x1, y1, text = '']) => ({
    text: text.replaceAll('&amp;', '&'),
    box: {
      x: Number(x0) * px,
      y: Number(y0) * px,
      width: (Number(x1) - Number(x0)) * px,
      height: (Number(y1) - Number(y0)) * px,
    },
  }));
}

function overlaps(left: PixelRect, right: PixelRect): boolean {
  const across = Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x);
  const down = Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y);
  return across > Math.min(left.width, right.width) / 2 && down > 0;
}

/** The unmarked words that do NOT come back, right word in the right place. */
async function lostWords(page: number): Promise<string[]> {
  const found = await wordsOf(readBack.bytes, page);
  return marked.kept
    .filter((word) => word.page === page)
    .filter(({ text, rect }) => {
      const box = pdfRectToPixels(rect, 0, LETTER, WIDTH_PX, HEIGHT_PX);
      return !found.some((word) => word.text === text && overlaps(word.box, box));
    })
    .map((word) => word.text);
}

beforeAll(async () => {
  if (!TOOLS_PRESENT) return;
  workspace = await mkdtemp(join(tmpdir(), 'librarius-burned-'));
  marked = await tenMarks();
  const source = join(workspace, 'source.pdf');
  await writeFile(source, marked.bytes);
  outcome = await applyRedactions(marked.bytes, optionsFor(marked), {
    render: nodeRenderPort,
    rasterize: (page) => photograph(source, page),
  });
  const { burned, result } = outcome;
  readBack = await readBurnedPages(deps, { docId: 'doc', bytes: result.bytes, burned, dpi: DPI });
}, 180_000);

afterAll(async () => {
  if (workspace !== '') await rm(workspace, { recursive: true, force: true });
});

describe.skipIf(!TOOLS_PRESENT)('a redaction read back by the real Tesseract', () => {
  it('shows Tesseract the burned picture with clean gaps for bars', () => {
    expect([...shown.keys()].sort()).toEqual([1, 2]);
    for (const { page, png, bars } of outcome.burned) {
      const saved = toOpaqueRgb(decodePng(png)).rgb;
      const seen = toOpaqueRgb(decodePng(shown.get(page) ?? new Uint8Array())).rgb;
      for (const bar of bars) {
        const middle = (bar.y + (bar.height >> 1)) * WIDTH_PX + bar.x + (bar.width >> 1);
        expect(saved[middle * 3]).toBe(0);
        expect(seen[middle * 3]).toBeGreaterThan(170);
      }
    }
  });

  it('saves the very picture the burn made, bars and all', async () => {
    const before = await picturesIn(outcome.result.bytes);
    expect(before).toHaveLength(2);
    expect(await picturesIn(readBack.bytes)).toEqual(before);
  });

  it('writes no word where a bar is', () => {
    for (const page of [1, 2]) {
      const reported = parseHocr(hocrOf.get(page) ?? '').words;
      expect(reported.length).toBeGreaterThan(100);
      const over = reported.filter(({ box }) =>
        barsOn(page).some(
          (bar) =>
            box.x0 < bar.x + bar.width &&
            box.x1 > bar.x &&
            box.y0 < bar.y + bar.height &&
            box.y1 > bar.y
        )
      );
      expect(over).toEqual([]);
    }
  });

  it('still passes the proof that every marked copy is gone', async () => {
    const proof = await verifyRedaction({
      bytes: readBack.bytes,
      targets: outcome.targets,
      pagesRebuilt: outcome.plan.pages,
      expectNoTextOnRebuiltPages: false,
      instancesDestroyed: outcome.plan.instanceCount,
    });
    expect(proof.verified).toBe(true);
    expect(proof.survivingStrings).toEqual([]);
  });

  it('leaves none of the marked terms for pdftotext or a search of every byte', async () => {
    expect(marked.goneTerms.length).toBeGreaterThanOrEqual(10);
    // Each term, and each word of it that no unmarked text also uses.
    const terms = marked.goneTerms.map((term) => term.toLowerCase());
    const alsoKept = (word: string): boolean =>
      marked.kept.some((kept) => kept.text.toLowerCase().includes(word));
    const pieces = terms.flatMap((term) => term.split(' '));
    const own = pieces.filter((word) => word.length > 4 && !alsoKept(word));
    expect(own.length).toBeGreaterThanOrEqual(15);
    const searched = [...new Set([...terms, ...own])];

    const file = join(workspace, 'attack.pdf');
    await writeFile(file, readBack.bytes);
    const text = run('pdftotext', ['-layout', file, '-']).toString().toLowerCase();
    expect(searched.filter((term) => text.includes(term))).toEqual([]);

    // Every stream inflated, every encoding tried. "harvest" is still on the
    // page: it shows the search is not blind.
    const cased = [...marked.goneTerms, ...marked.goneTerms.flatMap((term) => term.split(' '))];
    const needles = cased.filter((term) => searched.includes(term.toLowerCase()));
    const counts = countEachOccurrence(readBack.bytes, [...needles, 'harvest']);
    expect(counts.get('harvest')).toBeGreaterThan(0);
    expect(needles.filter((term) => counts.get(term) !== 0)).toEqual([]);
  });

  // Read with the bars still black, 12 words of page 1 came back wrong or not
  // at all: Tesseract takes a bar for letters and loses the words beside it.
  it('brings back every unmarked word of an ordinary page', async () => {
    expect(await lostWords(1)).toEqual([]);
  });

  it('brings back every word of pleading text beside a bar', async () => {
    // Tesseract drops lone one-digit line numbers from any page, marked or not.
    expect((await lostWords(2)).filter((word) => !/^\d$/.test(word))).toEqual([]);
  });
});
