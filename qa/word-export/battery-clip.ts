/// <reference types="node" />
/**
 * Text cut off by what holds it. Word cuts a line that does not fit its exact
 * line box or its table row, and the words are still in the file and in the
 * PDF's text — every measure made on words passes while the page shows a
 * line with its lower half missing (a caption's last line under the foot of
 * its box). Only the page's INK says so: a word that has ink through the
 * middle of its letters and none at their feet was cut off at the bottom; ink
 * at the feet and none through the middle, at the top.
 */

import { execFile } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { BboxPage, BboxWord } from './bbox';

const run = promisify(execFile);
/** Two pixels a point: enough to tell a letter's feet from its middle. */
const DPI = 144;
const SCALE = DPI / 72;
/** Darker than this (of 255) is ink. */
const INK = 140;

interface Raster {
  width: number;
  height: number;
  pixels: Uint8Array;
}

/** A binary PGM (P5), which is what `pdftoppm -gray` writes. */
function parsePgm(bytes: Uint8Array): Raster {
  const header = new TextDecoder('latin1').decode(bytes.subarray(0, 64));
  const match = /^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(header);
  if (match === null) throw new Error('pdftoppm did not write a grey picture.');
  const [whole = '', width = '0', height = '0'] = match;
  return { width: Number(width), height: Number(height), pixels: bytes.subarray(whole.length) };
}

async function rasterOf(pdfPath: string, page: number): Promise<Raster> {
  const scratch = await mkdtemp(path.join(tmpdir(), 'wb-ink-'));
  const prefix = path.join(scratch, 'p');
  const only = ['-f', String(page), '-l', String(page), '-singlefile'];
  await run('pdftoppm', ['-r', String(DPI), '-gray', ...only, pdfPath, prefix]);
  return parsePgm(new Uint8Array(await readFile(`${prefix}.pgm`)));
}

/** Whether any pixel of the band (points, from the page's top) is ink. */
function hasInk(raster: Raster, left: number, right: number, top: number, bottom: number): boolean {
  const x0 = Math.max(0, Math.floor(left * SCALE));
  const x1 = Math.min(raster.width, Math.ceil(right * SCALE));
  const y0 = Math.max(0, Math.floor(top * SCALE));
  const y1 = Math.min(raster.height, Math.ceil(bottom * SCALE));
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      if ((raster.pixels[y * raster.width + x] ?? 255) < INK) return true;
    }
  }
  return false;
}

/** Letters whose middles and feet both carry ink: no dashes, quotes, or small raised marks. */
function isMeasurable(word: BboxWord): boolean {
  return /^[A-Za-z0-9]{3,}[.,;:]?$/.test(word.text) && word.yMax - word.yMin >= 7;
}

function isCut(word: BboxWord, raster: Raster): boolean {
  const size = word.yMax - word.yMin;
  const middle = hasInk(
    raster,
    word.xMin,
    word.xMax,
    word.yMax - 0.45 * size,
    word.yMax - 0.2 * size
  );
  const feet = hasInk(raster, word.xMin, word.xMax, word.yMax - 0.18 * size, word.yMax + 0.5);
  return middle !== feet;
}

/** How many of the document's words are drawn with their top or bottom cut off. */
export async function cutWords(pdfPath: string, pages: readonly BboxPage[]): Promise<number> {
  let cut = 0;
  for (const page of pages) {
    const words = page.words.filter(isMeasurable);
    if (words.length === 0) continue;
    const raster = await rasterOf(pdfPath, page.page);
    cut += words.filter((word) => isCut(word, raster)).length;
  }
  return cut;
}
