/**
 * make-installer-art.mjs — draw the installer's sidebar and header pictures.
 *
 *   npm run build:installer-art
 *
 * Input  resources/brand/logo_light.svg   (the Legion logo; its colours too)
 * Output build/installerSidebar.bmp       (164x314, finish page and uninstaller)
 *        build/installerHeader.bmp        (150x57, the strip above the other pages)
 *
 * Without them the installer shows NSIS's stock blue-and-grey pictures. What
 * each picture holds, and the bitmap format, live in installer-art.mjs (tested);
 * this file only draws. Like make-icon.mjs it borrows the Chromium this repo
 * already ships, because nothing else here renders SVG. Set ART_PREVIEW_DIR to
 * also get PNG copies to look at.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';
import {
  ART,
  LOGO,
  bmpPixel,
  brandColours,
  cssColour,
  encodeBmp24,
  fitInto,
  layoutOf,
  readBmpHeader,
} from './installer-art.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/* global Image, document */
/**
 * Runs inside the page: the logo's inked area, in the SVG's own units, found by
 * drawing it once and looking for anything that is not paper. The logo file
 * carries wide margins; the pictures want the ink, not the margins.
 */
async function inkBox(svgText, paper) {
  const image = new Image();
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error('the logo SVG did not decode'));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
  });
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const ink = [0, 1, 2].some((c) => Math.abs(data[at + c] - paper[c]) > 24);
      if (!ink) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** Runs inside the page: paper, the band, the logo's ink in its box → RGBA, base64. */
async function paint(svgText, plan) {
  const image = new Image();
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error('the logo SVG did not decode'));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
  });
  const canvas = document.createElement('canvas');
  canvas.width = plan.width;
  canvas.height = plan.height;
  const context = canvas.getContext('2d');
  context.fillStyle = plan.paper;
  context.fillRect(0, 0, plan.width, plan.height);
  if (plan.band !== null) {
    context.fillStyle = plan.brand;
    context.fillRect(plan.band.x, plan.band.y, plan.band.width, plan.band.height);
  }
  const { ink, place } = plan;
  context.imageSmoothingQuality = 'high';
  context.drawImage(
    image,
    ink.x,
    ink.y,
    ink.width,
    ink.height,
    place.x,
    place.y,
    place.width,
    place.height
  );
  const pixels = context.getImageData(0, 0, plan.width, plan.height).data;
  let binary = '';
  for (let at = 0; at < pixels.length; at += 0x8000) {
    binary += String.fromCharCode(...pixels.subarray(at, at + 0x8000));
  }
  return { rgba: btoa(binary), png: canvas.toDataURL('image/png') };
}

async function run(window, fn, ...args) {
  const call = `(${fn.toString()})(${args.map((arg) => JSON.stringify(arg)).join(', ')})`;
  return window.webContents.executeJavaScript(call);
}

/** Loud, never a quietly wrong picture: size, format and the two colours are checked on disk. */
function verify(kind, file, colours) {
  const bytes = readFileSync(file);
  const header = readBmpHeader(bytes);
  const { width, height } = ART[kind];
  if (header.width !== width || header.height !== height || header.bitsPerPixel !== 24) {
    throw new Error(`${file}: ${header.width}x${header.height}, ${header.bitsPerPixel}-bit`);
  }
  const same = (a, b) => a.every((channel, index) => channel === b[index]);
  if (!same(bmpPixel(bytes, 0, 0), colours.paper)) throw new Error(`${file}: no paper`);
  const band = layoutOf(kind).band;
  if (band !== null && !same(bmpPixel(bytes, 0, height - 1), colours.brand)) {
    throw new Error(`${file}: no brand band`);
  }
}

async function main() {
  const svgText = readFileSync(join(ROOT, LOGO), 'utf8');
  const colours = brandColours(svgText);
  const window = new BrowserWindow({ show: false, width: 400, height: 400 });
  await window.loadURL('data:text/html,<!doctype html><title>installer art</title>');
  const ink = await run(window, inkBox, svgText, colours.paper);
  if (ink.width <= 0 || ink.height <= 0) throw new Error(`${LOGO}: no ink found`);

  const previews = process.env.ART_PREVIEW_DIR;
  for (const kind of Object.keys(ART)) {
    const layout = layoutOf(kind);
    const place = fitInto(layout.logo, ink.width, ink.height);
    const plan = {
      ...layout,
      ink,
      place,
      paper: cssColour(colours.paper),
      brand: cssColour(colours.brand),
    };
    const { rgba, png } = await run(window, paint, svgText, plan);
    const file = join(ROOT, ART[kind].file);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, encodeBmp24(layout.width, layout.height, Buffer.from(rgba, 'base64')));
    verify(kind, file, colours);
    console.warn(`${kind}: ${file} (${layout.width}x${layout.height}, 24-bit BMP)`);
    if (previews !== undefined) {
      mkdirSync(previews, { recursive: true });
      writeFileSync(join(previews, `${kind}.png`), Buffer.from(png.split(',')[1], 'base64'));
    }
  }
}

app.disableHardwareAcceleration();
app
  .whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
