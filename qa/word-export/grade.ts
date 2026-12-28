/// <reference types="node" />
/**
 * One document through the whole pipeline and back: recognise any scanned
 * pages, build the .docx with the app's own exporter, render it in real Word,
 * measure the rendering against the source, and leave the evidence on disk —
 * the .docx, Word's PDF, a JSON report, and side-by-side PNGs.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { layoutsOf } from '@renderer/lib/layout/node-pipeline.testkit';
import { cutWords } from './battery-clip';
import { drawnMarksOf } from './battery-rules';
import type { DrawnMarks } from './battery-rules';
import { wordsOf } from './bbox';
import { compareDocuments, summarize } from './compare';
import type { Fidelity } from './compare';
import { readPdf } from './ocr';
import { exportLikeTheApp } from './page-pictures';
import { rasterizePages, renderWithWord } from './word-render';

export interface Graded {
  name: string;
  fidelity: Fidelity;
  /** Blanks to sign and rows of leader dots: how many the source drew, how many Word's page still has. */
  marks: DrawnMarks;
  /** Words Word's page draws with their top or bottom cut off by a line box or a table row. */
  cut: number;
  summary: string[];
  notes: string[];
  docxPath: string;
  renderedPath: string;
}

export interface GradeOptions {
  /** Side-by-side PNGs; off for very long documents. */
  png?: boolean;
  /** Measure against this PDF instead of the source (a scan is measured against what was scanned). */
  truthPath?: string;
}

export async function grade(
  sourcePath: string,
  outputDir: string,
  options: GradeOptions = {}
): Promise<Graded> {
  const name = path.basename(sourcePath).replace(/\.pdf$/i, '');
  const { build, recognized, pictures } = await exportLikeTheApp(sourcePath, name);
  await mkdir(path.join(outputDir, 'png'), { recursive: true });
  const docxPath = path.join(outputDir, `${name}.docx`);
  await writeFile(docxPath, build.bytes);
  const renderedPath = await renderWithWord(docxPath, outputDir);
  const truthPath = options.truthPath ?? sourcePath;
  const [truthWords, renderedWords] = [await wordsOf(truthPath), await wordsOf(renderedPath)];
  const fidelity = compareDocuments(truthWords, renderedWords);
  const marks = drawnMarksOf(
    await layoutsOf(await readPdf(truthPath)),
    await layoutsOf(await readPdf(renderedPath)),
    truthWords,
    renderedWords
  );
  const summary = summarize(fidelity);
  await writeFile(
    path.join(outputDir, `${name}.fidelity.json`),
    JSON.stringify(
      {
        source: sourcePath,
        recognized,
        pictures,
        notes: build.notes,
        receipt: build.receipt,
        summary,
        marks,
        fidelity,
      },
      null,
      2
    )
  );
  if (options.png !== false) {
    await rasterizePages(truthPath, path.join(outputDir, 'png', `src-${name}`));
    await rasterizePages(renderedPath, path.join(outputDir, 'png', name));
  }
  const cut = await cutWords(renderedPath, renderedWords);
  return { name, fidelity, marks, cut, summary, notes: build.notes, docxPath, renderedPath };
}
