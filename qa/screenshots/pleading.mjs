// Pleading-paper drawing helpers for the FICTIONAL screenshot documents.
// 28 numbered lines, double rule left, single rule right, footer title.
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFName, PDFOperator, PDFString, rgb } from 'pdf-lib';
import { readFileSync } from 'node:fs';

export { PDFDocument, PDFName, PDFOperator, PDFString, rgb };

export const W = 612;
export const H = 792;
export const LEFT = 108;
export const RIGHT = 540;
const FIRST_BASELINE = 708;
export const STEP = 24;

export async function fonts(pdf) {
  pdf.registerFontkit(fontkit);
  const dir = '/usr/share/fonts/truetype/msttcorefonts/';
  const load = (f) => pdf.embedFont(readFileSync(dir + f), { subset: false });
  return {
    roman: await load('Times_New_Roman.ttf'),
    bold: await load('Times_New_Roman_Bold.ttf'),
    italic: await load('Times_New_Roman_Italic.ttf'),
    mono: await load('Courier_New.ttf'),
    sans: await load('Arial.ttf'),
    sansBold: await load('Arial_Bold.ttf'),
  };
}

/** Baseline of numbered line n (1..28), optionally half a step down. */
export const lineY = (n, half = 0) => FIRST_BASELINE - (n - 1) * STEP - half * 12;

export function pleadingPage(pdf, f, footerTitle, pageNo) {
  const page = pdf.addPage([W, H]);
  const ink = rgb(0, 0, 0);
  for (let n = 1; n <= 28; n++) {
    const label = String(n);
    const width = f.roman.widthOfTextAtSize(label, 12);
    page.drawText(label, { x: 88 - width, y: lineY(n), size: 12, font: f.roman, color: ink });
  }
  page.drawLine({ start: { x: 96, y: 0 }, end: { x: 96, y: H }, thickness: 0.6, color: ink });
  page.drawLine({ start: { x: 99, y: 0 }, end: { x: 99, y: H }, thickness: 0.6, color: ink });
  page.drawLine({ start: { x: 552, y: 0 }, end: { x: 552, y: H }, thickness: 0.6, color: ink });
  page.drawLine({
    start: { x: LEFT, y: 44 },
    end: { x: RIGHT, y: 44 },
    thickness: 0.8,
    color: ink,
  });
  centre(page, f.roman, `- ${pageNo} -`, 10, 32);
  centre(page, f.roman, footerTitle, 8, 20);
  return page;
}

export function centre(page, font, text, size, y, left = LEFT, right = RIGHT) {
  const width = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: left + (right - left - width) / 2, y, size, font });
}

/** Word-wrap text into lines that fit `width` at `size`. */
export function wrap(font, text, size, width, firstIndent = 0) {
  const words = text.split(' ');
  const out = [];
  let line = '';
  let limit = width - firstIndent;
  for (const word of words) {
    const tryLine = line === '' ? word : `${line} ${word}`;
    if (font.widthOfTextAtSize(tryLine, size) > limit && line !== '') {
      out.push(line);
      line = word;
      limit = width;
    } else line = tryLine;
  }
  if (line !== '') out.push(line);
  return out;
}

/**
 * A double-spaced paragraph from numbered line `start`; returns the next free
 * line. First line indented half an inch.
 */
export function paragraph(page, font, text, start, { indent = 36, size = 12 } = {}) {
  const rows = wrap(font, text, size, RIGHT - LEFT, indent);
  rows.forEach((row, i) => {
    page.drawText(row, { x: LEFT + (i === 0 ? indent : 0), y: lineY(start + i), size, font });
  });
  return start + rows.length;
}

export function annotate(pdf, page, dict) {
  const annotation = pdf.context.register(pdf.context.obj({ Type: 'Annot', ...dict }));
  const existing = page.node.Annots() ?? pdf.context.obj([]);
  existing.push(annotation);
  page.node.set(PDFName.of('Annots'), existing);
  return annotation;
}

export function bookmarks(pdf, entries) {
  // entries: [{ title, page }] flat outline
  const ctx = pdf.context;
  const outlineRef = ctx.nextRef();
  const refs = entries.map(() => ctx.nextRef());
  entries.forEach((entry, i) => {
    const dict = {
      Title: PDFString.of(entry.title),
      Parent: outlineRef,
      Dest: [pdf.getPage(entry.page - 1).ref, PDFName.of('XYZ'), null, null, null],
    };
    if (i > 0) dict.Prev = refs[i - 1];
    if (i < entries.length - 1) dict.Next = refs[i + 1];
    ctx.assign(refs[i], ctx.obj(dict));
  });
  ctx.assign(
    outlineRef,
    ctx.obj({
      Type: 'Outlines',
      First: refs[0],
      Last: refs[refs.length - 1],
      Count: entries.length,
    })
  );
  pdf.catalog.set(PDFName.of('Outlines'), outlineRef);
}
