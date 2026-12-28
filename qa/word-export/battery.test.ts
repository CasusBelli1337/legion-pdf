/// <reference types="node" />
/**
 * The battery: a folder of real filings (kept OUTSIDE the repository, under
 * anonymous names) graded on the fixed rubric in `battery-metrics.ts` and the
 * editing probe in `battery-edit.ts`.
 *
 *   WORD_BATTERY=<folder> WORD_BATTERY_RUN=<label> npm run test:word -- battery
 *
 * reads `<folder>/src/*.pdf` and writes `<folder>/runs/<label>/<name>.json`
 * with the .docx and Word's PDF beside it. Renders are cached by the .docx's
 * hash in `<folder>/cache`, so a re-run after a code change renders only what
 * changed. `WORD_BATTERY_SHARD=2/4` takes every fourth file, for several
 * processes at once; `WORD_BATTERY_ONLY=F07,F12` takes the named files;
 * `WORD_BATTERY_EDIT=0` leaves the editing probes out, and
 * `WORD_BATTERY_PROBES=1` runs only the probes, over the .docx files an earlier
 * run of that label left (so an older build is probed the way the newest is).
 * Nothing here asserts a threshold: `battery-report.py` reads the records.
 */

import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { editProbes } from './battery-probes';
import { cutWords } from './battery-clip';
import { docxShapeOf, lostWordsOf, metricsOf } from './battery-metrics';
import { layoutsOf } from '@renderer/lib/layout/node-pipeline.testkit';
import { drawnMarksOf } from './battery-rules';
import { wordsOf } from './bbox';
import { compareDocuments } from './compare';
import { readPdf, tesseractReachable } from './ocr';
import { exportLikeTheApp } from './page-pictures';
import { renderCached } from './render-cache';
import { popplerReachable, wordReachable } from './word-render';

const folder = process.env.WORD_BATTERY;
const label = process.env.WORD_BATTERY_RUN ?? 'run';
const ready =
  folder !== undefined &&
  existsSync(path.join(folder, 'src')) &&
  wordReachable() &&
  popplerReachable() &&
  tesseractReachable();

function mine(files: readonly string[]): string[] {
  const only = process.env.WORD_BATTERY_ONLY?.split(',');
  const [shard = 1, of = 1] = (process.env.WORD_BATTERY_SHARD ?? '1/1').split('/').map(Number);
  return files
    .filter((file) => only === undefined || only.includes(file.replace(/\.pdf$/i, '')))
    .filter((_, index) => index % of === shard - 1);
}

async function gradeOne(dir: string, file: string): Promise<Record<string, unknown>> {
  const name = file.replace(/\.pdf$/i, '');
  const source = path.join(dir, 'src', file);
  const out = path.join(dir, 'runs', label, name);
  const cache = path.join(dir, 'cache');
  const started = Date.now();
  const exported = await exportLikeTheApp(source, name);
  const { build, recognized, pictures, scanned } = exported;
  await writeFile(`${out}.docx`, build.bytes);
  await copyFile(await renderCached(`${out}.docx`, cache), `${out}.word.pdf`);
  const [sourceWords, exportedWords] = [await wordsOf(source), await wordsOf(`${out}.word.pdf`)];
  const fidelity = compareDocuments(sourceWords, exportedWords);
  const shape = await docxShapeOf(build.bytes);
  const textLayouts = exported.layouts.filter((layout) => !pictures.includes(layout.page));
  const renderedLayouts = await layoutsOf(await readPdf(`${out}.word.pdf`));
  const rendered = textLayouts.map((layout) => renderedLayouts[layout.page - 1]);
  const marks = drawnMarksOf(
    textLayouts,
    rendered,
    sourceWords.filter((page) => !pictures.includes(page.page)),
    exportedWords
  );
  // Invisible text (a scan's layer) has no ink in the source: only what Word draws is counted there.
  const cutInSource = scanned.length > 0 ? 0 : await cutWords(source, sourceWords);
  const cut = Math.max(0, (await cutWords(`${out}.word.pdf`, exportedWords)) - cutInSource);
  return {
    name,
    cutWords: cut,
    seconds: Math.round((Date.now() - started) / 1000),
    metrics: metricsOf(fidelity, sourceWords, exportedWords, shape, pictures),
    shape,
    marks,
    recognized: recognized.length,
    pictures: pictures.length,
    picturePages: pictures,
    scannedPages: scanned.length,
    notes: build.notes,
    lost: lostWordsOf(
      sourceWords.filter((page) => !pictures.includes(page.page)),
      exportedWords
    ).slice(0, 60),
    pages: fidelity.pages.map((page) => ({
      page: page.page,
      words: page.sourceWords,
      missing: page.missing.length,
      missingSample: page.missing.slice(0, 14).join(' '),
      extraSample: page.extra.slice(0, 14).join(' '),
      extra: page.extra.length,
      medianDy: Number(page.medianDy.toFixed(2)),
      p95Dy: Number(page.p95Dy.toFixed(2)),
      numbers: page.lineNumbers.length,
      numbersOff: page.lineNumbers.filter(
        (entry) => entry.dy === null || Math.abs(entry.dy - page.shiftDy) > 0.5
      ).length,
    })),
    ...(await editProbes(build.bytes, out, cache)),
  };
}

/** A battery is hours of Word renders; the suite's ten-minute limit is for one fixture. */
const BATTERY_TIMEOUT_MS = 8 * 3_600_000;

async function gradeSafely(dir: string, file: string): Promise<Record<string, unknown>> {
  try {
    return await gradeOne(dir, file);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { name: file.replace(/\.pdf$/i, ''), failed: message.split('\n')[0] };
  }
}

/** Only the probes, over the files a run of this label already exported and rendered. */
async function probeOnly(dir: string, file: string): Promise<void> {
  const out = path.join(dir, 'runs', label, file.replace(/\.pdf$/i, ''));
  if (!existsSync(`${out}.docx`) || !existsSync(`${out}.word.pdf`)) return;
  const docx = new Uint8Array(await readFile(`${out}.docx`));
  const probes = await editProbes(docx, out, path.join(dir, 'cache'));
  await writeFile(`${out}.probes.json`, JSON.stringify(probes, null, 1));
}

describe.skipIf(!ready)('Word export battery over real filings', () => {
  it(
    'grades every document on the rubric',
    async () => {
      const dir = folder as string;
      const runDir = path.join(dir, 'runs', label);
      await mkdir(runDir, { recursive: true });
      const all = (await readdir(path.join(dir, 'src'))).filter((f) => /\.pdf$/i.test(f)).sort();
      const files = mine(all);
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        if (process.env.WORD_BATTERY_PROBES === '1') {
          await probeOnly(dir, file);
          continue;
        }
        const record = path.join(runDir, `${file.replace(/\.pdf$/i, '')}.json`);
        // A run that was cut short picks up where it stopped.
        if (existsSync(record) && process.env.WORD_BATTERY_FORCE !== '1') continue;
        const result = await gradeSafely(dir, file);
        await writeFile(record, JSON.stringify(result, null, 1));
        process.stdout.write(`${file} ${JSON.stringify(result.metrics ?? result.failed)}\n`);
      }
      const written = (await readdir(runDir)).filter((name) => name.endsWith('.json'));
      expect(written.length).toBeGreaterThanOrEqual(files.length);
    },
    BATTERY_TIMEOUT_MS
  );
});
