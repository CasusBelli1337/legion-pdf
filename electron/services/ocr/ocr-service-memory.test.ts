/**
 * A scan larger than the free memory: refused before a page is read, stopped
 * with what was read kept, and finished later without reading a page twice.
 */

import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { detectTextLayer } from '@core/ocr';
import { inkedPng } from '@core/ocr/png-fixture.testkit';
import { OcrService } from './ocr-service';
import type { OcrProgress } from './ocr-service';
import type { HeldMemory } from './memory-gate';
import { OcrCancelledError } from './tesseract-cli';

const GB = 1024 ** 3;
const HOCR = `<div class='ocr_page' title='bbox 0 0 255 330'><span class='ocrx_word'
  title='bbox 20 30 120 45; x_wconf 94'>CONFIDENTIAL-EXHIBIT</span></div>`;
const OPTIONS = { pages: [1, 2, 3], language: 'eng', dpi: 300 };

let tempRoot = '';
beforeEach(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'librarius-ocr-test-'));
});
afterEach(() => rm(tempRoot, { recursive: true, force: true }));

async function threePages(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  for (let index = 0; index < 3; index += 1) document.addPage([612, 792]);
  return document.save();
}

function harness(keepsPages = true) {
  const machine = { freeMemBytes: 8 * GB };
  const progress: OcrProgress[] = [];
  const pages: number[] = [];
  const whileReading = vi.fn(async (_page: number): Promise<void> => undefined);
  const held: HeldMemory = { heldBy: () => null, bytes: () => 8 * GB, setWaiting: () => undefined };
  const service = new OcrService({
    heldMemory: held,
    requestRaster: async ({ page }) => {
      pages.push(page);
      await whileReading(page);
      return { requestId: 'r', png: inkedPng(255, 330), widthPx: 255, heightPx: 330 };
    },
    emitProgress: (event) => progress.push(event),
    locate: () => ({ command: '/fake/tesseract', source: 'bundled', tessdataPrefix: null }),
    measureMachine: async () => ({ cores: 2, idleFraction: 1, ...machine }),
    runHocr: async () => HOCR,
    tempRoot,
    keepsPages,
    measureEveryMs: 1,
  });
  return { held, machine, progress, pages, service, whileReading };
}

describe('a scan that does not fit in the free memory', () => {
  it('is refused before a single page is read', async () => {
    const { machine, pages, service } = harness();
    machine.freeMemBytes = 0.1 * GB;
    await expect(service.run('doc-1', await threePages(), OPTIONS)).rejects.toThrow(
      /not enough free memory to recognize this scan.*It was not started/
    );
    expect(pages).toEqual([]);
  });

  it('says it is waiting while a document just opened holds the memory, then starts', async () => {
    const { machine, pages, progress, service, held } = harness();
    machine.freeMemBytes = 0.1 * GB;
    held.heldBy = () => 'opening';
    setTimeout(() => (machine.freeMemBytes = 8 * GB), 40);
    await service.run('doc-1', await threePages(), OPTIONS);
    expect(progress[0]).toMatchObject({ phase: 'Waiting for free memory', current: 0, total: 0 });
    expect(progress[0]?.message).toContain('has only just opened');
    expect(pages).toHaveLength(3);
  });

  it('can be canceled while it waits, before a page is read', async () => {
    const { machine, pages, service, held } = harness();
    machine.freeMemBytes = 0.1 * GB;
    held.heldBy = () => 'opening';
    setTimeout(() => service.cancel('doc-1'), 20);
    await expect(service.run('doc-1', await threePages(), OPTIONS)).rejects.toThrow(
      new OcrCancelledError().message
    );
    expect(pages).toEqual([]);
  });

  it('is started when the memory comes back while it is still looking', async () => {
    const { machine, service } = harness();
    machine.freeMemBytes = 0.1 * GB;
    setTimeout(() => (machine.freeMemBytes = 8 * GB), 3);
    await expect(service.run('doc-1', await threePages(), OPTIONS)).resolves.toBeDefined();
  });

  it('keeps every page when only the last step does not fit, and reads none twice', async () => {
    const { machine, pages, service, whileReading } = harness();
    const bytes = await threePages();
    whileReading.mockImplementation(async (page) => {
      if (page === 3) machine.freeMemBytes = 0.25 * GB;
    });
    await expect(service.run('doc-1', bytes, OPTIONS)).rejects.toThrow(
      /All 3 pages had been read, and what was read is kept/
    );
    expect(await readdir(tempRoot)).toEqual([]);

    machine.freeMemBytes = 8 * GB;
    const result = await service.run('doc-1', bytes, OPTIONS);
    expect([...pages].sort()).toEqual([1, 2, 3]);
    expect(result.detail.wordsPerPage).toEqual([1, 1, 1]);
    expect((await detectTextLayer(result.bytes)).pagesWithText).toEqual([1, 2, 3]);
  });

  it('stops part-way when memory runs out, then goes on with the pages still missing', async () => {
    const { machine, pages, progress, service, whileReading } = harness();
    const bytes = await threePages();
    whileReading.mockImplementation(async (page) => {
      if (page !== 3) return;
      machine.freeMemBytes = 0.05 * GB;
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    await expect(service.run('doc-1', bytes, OPTIONS)).rejects.toThrow(
      /Of 3 pages, 2 had been read.*it goes on from there/
    );

    machine.freeMemBytes = 8 * GB;
    whileReading.mockImplementation(async () => undefined);
    progress.length = 0;
    const result = await service.run('doc-1', bytes, OPTIONS);
    expect(pages.filter((page) => page !== 3).sort()).toEqual([1, 2]);
    expect(progress[0]).toMatchObject({ current: 2, total: 3 });
    expect(result.detail.pagesOcred).toEqual([1, 2, 3]);
  });

  it('reads every page again once the document has changed', async () => {
    const { machine, pages, service, whileReading } = harness();
    whileReading.mockImplementation(async (page) => {
      if (page === 3) machine.freeMemBytes = 0.25 * GB;
    });
    await expect(service.run('doc-1', await threePages(), OPTIONS)).rejects.toThrow(/kept/);
    machine.freeMemBytes = 8 * GB;
    whileReading.mockImplementation(async () => undefined);
    await service.run('doc-1', await threePages(), OPTIONS);
    expect(pages).toHaveLength(6);
  });

  it('never says pages are kept in a run that cannot keep them', async () => {
    const { machine, service, whileReading } = harness(false);
    whileReading.mockImplementation(async (page) => {
      if (page === 3) machine.freeMemBytes = 0.25 * GB;
    });
    await expect(service.run('doc-1', await threePages(), OPTIONS)).rejects.toThrow(
      /All 3 pages had been read; no text was added to any page/
    );
  });
});
