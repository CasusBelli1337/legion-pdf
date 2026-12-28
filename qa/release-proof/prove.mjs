// One document, start to finish: run the flow in the app, attack the saved
// file, compare the pictures, and return the rows for the report.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { attackFile } from './attack.mjs';
import { byteRows } from './byte-rows.mjs';
import {
  batesNumbers,
  flowRows,
  metadataRows,
  redactedPages,
  row,
  structureRows,
} from './checks.mjs';
import { contentCheck, readersCheck, reopenedCheck, savedCheck } from './compare.mjs';
import { runFlow } from './flow.mjs';
import { readPagesBack } from './read-back.mjs';
import { cmpBytes } from './report.mjs';
import { controlRows, goneComments, layerRows } from './side-checks.mjs';

/**
 * A difference between readers that is known and explained, or null. One is
 * built in: while the saved file still has layers, readers disagree by design
 * about the page whose layer is hidden on screen but set to print.
 */
function expectedDifference(doc, attack) {
  const hasLayers = attack.carriers?.catalogKeys.includes('OCProperties') ?? false;
  return (page) => {
    if (doc.layers === undefined || page !== doc.layers.page || !hasLayers) return null;
    return 'the print-only layer: a reader that draws for paper shows it, one that draws for the screen does not';
  };
}

async function pictureRows(doc, record, attack, readers, outDir) {
  mkdirSync(outDir, { recursive: true });
  const sameBytes = cmpBytes(record.beforePath, record.savedPath);
  const gone = await goneComments(doc, record, attack);
  const facts = {
    pages: attack.pdfjs.pages,
    bates: batesNumbers(record.pagesOut),
    redactedPages: redactedPages(record.rounds),
    goneComments: gone.pages,
  };
  const rows = [
    ...gone.rows,
    row(
      'save: the saved file is the document the app held',
      sameBytes ? 'PASS' : 'NOTE',
      sameBytes ? 'byte for byte' : 'Save rewrote the bytes – the picture rows below compare them'
    ),
    ...reopenedCheck(record, outDir),
    ...savedCheck(record, readers, sameBytes),
  ];
  const between = readersCheck(record, readers, expectedDifference(doc, attack), outDir);
  rows.push(...between.rows, ...contentCheck(record, doc, readers[0], facts, outDir));
  return { rows, readerFindings: between.findings };
}

/** The record without the pictures, for the JSON report. */
function slim(record) {
  const sizes = (pictures) => pictures.map((image) => `${image.width}x${image.height}`);
  return {
    ...record,
    shownAtOpen: sizes(record.shownAtOpen),
    shownBeforeSave: sizes(record.shownBeforeSave),
    shownAfterReopen: sizes(record.shownAfterReopen),
  };
}

async function flowAndAttack(doc, dir, { tools, readers, appDir }) {
  const record = await runFlow(doc, dir);
  const scratch = path.join(dir, 'scratch');
  const terms = doc.terms.map((term) => term.text);
  const attack = await attackFile(record.savedPath, terms, tools, scratch, appDir);
  const readBack = readPagesBack(tools, record.savedPath, attack.structure.pages, terms, scratch);
  const pictures = await pictureRows(doc, record, attack, readers, path.join(dir, 'evidence'));
  const rows = [
    ...flowRows(doc, record, attack),
    ...(await controlRows(doc, tools, scratch, appDir)),
    ...byteRows(doc, attack, readBack),
    ...structureRows(attack),
    ...metadataRows(record, attack),
    ...(await layerRows(doc, record, attack)),
    ...pictures.rows,
  ];
  return {
    rows,
    record: slim(record),
    attack: { ...attack, pdfjs: undefined },
    readerFindings: pictures.readerFindings,
  };
}

/** Proves one document. Never throws: a crash is a FAIL row with the reason. */
export async function proveDocument(doc, context) {
  const dir = path.join(context.workDir, doc.id);
  const started = Date.now();
  const seconds = () => Math.round((Date.now() - started) / 1000);
  try {
    const result = await flowAndAttack(doc, dir, context);
    return { doc, ...result, seconds: seconds(), dir };
  } catch (error) {
    const why = String(error.stack ?? error)
      .split('\n')
      .slice(0, 3)
      .join(' ');
    const rows = [row('flow: the document went through the app', 'FAIL', why)];
    return { doc, rows, record: null, attack: null, readerFindings: [], seconds: seconds(), dir };
  }
}
