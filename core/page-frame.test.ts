import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { PDFDocument, PDFName, PDFNull, PDFNumber } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, it } from 'vitest';
import { hidesPart, PageFrameError, shownFrame, visibleFrame } from './page-frame';
import { sheets, sheetBytes } from './ops/visible-frame.testkit';

it.each(sheets)('agrees with the renderer on $name', async (spec) => {
  const bytes = await sheetBytes(spec);
  const { crop, rotation, userUnit } = visibleFrame((await PDFDocument.load(bytes)).getPage(0));
  const task = getDocument({ data: bytes, verbosity: 0 });
  try {
    const page = await (await task.promise).getPage(1);
    expect([crop.x, crop.y, crop.x + crop.width, crop.y + crop.height]).toEqual(page.view);
    expect([rotation, userUnit]).toEqual([page.rotate, page.userUnit]);
  } finally {
    await task.destroy();
  }
});

it('inherits reference-valued boxes and turns, but never the parent unit', async () => {
  const document = await PDFDocument.create();
  const { context } = document;
  const page = document.addPage();
  const tree = document.catalog.Pages();
  page.node.delete(PDFName.MediaBox);
  tree.set(PDFName.MediaBox, context.register(context.obj([300, 500, -20, -40])));
  tree.set(PDFName.CropBox, context.obj([context.register(PDFNumber.of(-60)), 0, 200, 600]));
  tree.set(PDFName.Rotate, PDFNumber.of(-450));
  tree.set(PDFName.of('UserUnit'), PDFNumber.of(2));
  expect(visibleFrame(page)).toMatchObject({
    crop: { x: -20, y: 0, width: 220, height: 500 },
    rotation: 270,
    userUnit: 1,
  });
});

it('uses the Letter and media fallbacks for missing or malformed entries', async () => {
  const document = await PDFDocument.create();
  const page = document.addPage();
  page.node.delete(PDFName.MediaBox);
  page.node.set(PDFName.CropBox, document.context.obj([1, 2, 3]));
  page.node.set(PDFName.of('UserUnit'), PDFNumber.of(-2));
  expect(visibleFrame(page)).toMatchObject({
    crop: { x: 0, y: 0, width: 612, height: 792 },
    rotation: 0,
    userUnit: 1,
  });
});

it.each([
  [PDFName.MediaBox, [0, 2, 30, 2]],
  [PDFName.CropBox, [8, 4, 8, 80]],
  [PDFName.CropBox, [300, 0, 350, 100]],
  [PDFName.CropBox, [310, 0, 350, 100]],
  [PDFName.MediaBox, [0, 0, Infinity, 70]],
  [PDFName.CropBox, [NaN, 0, 200, 70]],
] as const)('refuses unusable %s %j with the page number', async (key, values) => {
  const document = await PDFDocument.create();
  document.addPage();
  const page = document.addPage([300, 300]);
  page.node.set(key, document.context.obj([...values]));
  expect(() => visibleFrame(page)).toThrow(PageFrameError);
  expect(() => visibleFrame(page)).toThrow(/^Page 2 [^.]+\.$/);
});

// A proof sheet copies these entries verbatim, without measuring them.
// A form widget's border width and appearance rotation belong to the widget.
const exceptions: Record<string, RegExp> = {
  'core/ops/scrub-render-sheet.ts':
    /^\s*(\.\.\.\['(Resources|Rotate)'|const value = key === 'UserUnit')/,
  'core/ops/field-appearance.ts': /widget\.get(BorderStyle|AppearanceCharacteristics)\(\)/,
};

const raw =
  /\bget(CropBox|MediaBox|BleedBox|TrimBox|ArtBox|Rotation|Size|Width|Height)\b|(?:\.(?:CropBox|MediaBox|BleedBox|TrimBox|ArtBox|Rotate|UserUnit)\b|["'\x60](?:CropBox|MediaBox|BleedBox|TrimBox|ArtBox|Rotate|UserUnit)["'\x60])/;
it.each([
  'page["getBleedBox"]()',
  'const f = page.getTrimBox',
  "page['getArtBox']",
  'const {getWidth} = page',
  "PDFName['CropBox']",
])('guards %s', (code) => expect(raw.test(code)).toBe(true));

it('keeps raw page measurements behind #seam:visible-frame', () => {
  const root = resolve(import.meta.dirname, '..');
  const violations: string[] = [];
  for (const zone of ['core', 'electron']) {
    const folder = join(root, zone);
    for (const file of readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(file) || /\.(test|testkit)\.|test-fixtures\.ts$/.test(file)) continue;
      const path = relative(root, join(folder, file)).replaceAll('\\', '/');
      if (path === 'core/page-frame.ts') continue;
      const lines = readFileSync(join(folder, file), 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (raw.test(line) && !exceptions[path]?.test(line)) violations.push(`${path}:${i + 1}`);
      });
    }
  }
  expect(violations).toEqual([]);
});

it('does not call a page cropped because its turn makes no sense', async () => {
  const doc = await PDFDocument.create();
  const whole = doc.addPage([200, 200]);
  whole.setCropBox(0, 0, 200, 200);
  whole.node.set(PDFName.of('Rotate'), PDFNull);
  const cut = doc.addPage([200, 200]);
  cut.setCropBox(0, 0, 100, 200);
  cut.node.set(PDFName.of('Rotate'), PDFNull);
  expect([hidesPart(whole), hidesPart(cut)]).toEqual([false, true]);
});

it.each([
  ['an empty crop', [100, 100, 100, 500]],
  ['a crop of nothing at the corner', [0, 0, 0, 0]],
  ['a crop off the sheet', [700, 800, 900, 1000]],
  ['a crop of three numbers', [1, 2, 3]],
])('shows %s as pdf.js does, and only redaction refuses it', async (_name, crop) => {
  const document = await PDFDocument.create();
  const page = document.addPage([300, 400]);
  page.node.set(PDFName.CropBox, document.context.obj(crop));
  const task = getDocument({ data: await document.save(), verbosity: 0 });
  try {
    const { view } = await (await task.promise).getPage(1);
    const shown = shownFrame(page).crop;
    expect([shown.x, shown.y, shown.x + shown.width, shown.y + shown.height]).toEqual(view);
  } finally {
    await task.destroy();
  }
  if (crop.length === 4) expect(() => visibleFrame(page)).toThrow(PageFrameError);
});

it.each(sheets)('is one rule on ordinary paper – $name', async (spec) => {
  const page = (await PDFDocument.load(await sheetBytes(spec))).getPage(0);
  expect(shownFrame(page)).toEqual(visibleFrame(page));
});
