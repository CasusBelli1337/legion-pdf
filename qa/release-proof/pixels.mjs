// Pictures for the release proof, with no image library: raw PPM/PGM in (what
// pdftoppm, Ghostscript and MuPDF write), PNG out (for the evidence folder), and
// the two comparisons the proof makes – bit-exact, and "would a reader see it".
import { deflateSync } from 'node:zlib';

/** A picture: 8-bit RGB, row by row. */
export function picture(width, height, rgb) {
  if (rgb.length !== width * height * 3) {
    throw new Error(`picture: ${rgb.length} bytes for ${width}x${height}`);
  }
  return { width, height, rgb };
}

/** Width, height and maximum from a PNM header (comments skipped), and where the samples start. */
function pnmHeader(bytes) {
  const isSpace = (at) => /\s/.test(String.fromCharCode(bytes[at]));
  const fields = [];
  let at = 2;
  while (fields.length < 3) {
    while (isSpace(at)) at += 1;
    if (bytes[at] === 0x23) {
      while (bytes[at] !== 0x0a) at += 1;
      continue;
    }
    let text = '';
    while (!isSpace(at)) text += String.fromCharCode(bytes[at++]);
    fields.push(Number(text));
  }
  return { fields, bodyAt: at + 1 };
}

/** Reads a binary PPM (P6) or PGM (P5) with 8-bit samples. */
export function readPnm(bytes) {
  const magic = String.fromCharCode(bytes[0], bytes[1]);
  if (magic !== 'P6' && magic !== 'P5') throw new Error(`not a raw PPM/PGM (${magic})`);
  const { fields, bodyAt } = pnmHeader(bytes);
  const [width, height, max] = fields;
  if (max !== 255) throw new Error(`PNM with ${max} levels is not supported`);
  const body = bytes.subarray(bodyAt);
  if (magic === 'P6')
    return picture(width, height, Buffer.from(body.subarray(0, width * height * 3)));
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i += 1) rgb.fill(body[i], i * 3, i * 3 + 3);
  return picture(width, height, rgb);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}

/** PNG bytes of 8-bit samples: 3 channels (RGB) or 1 (grey). */
export function encodePng(width, height, samples, channels = 3) {
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    samples.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, channels === 3 ? 2 : 0, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export const toPng = (image) => encodePng(image.width, image.height, image.rgb);

/** Bit-exact comparison: how many pixels differ at all, and the largest step. */
export function exactDiff(a, b) {
  if (a.width !== b.width || a.height !== b.height) {
    return { sameSize: false, pixels: -1, maxStep: 255 };
  }
  let pixels = 0;
  let maxStep = 0;
  for (let i = 0; i < a.rgb.length; i += 3) {
    const step = Math.max(
      Math.abs(a.rgb[i] - b.rgb[i]),
      Math.abs(a.rgb[i + 1] - b.rgb[i + 1]),
      Math.abs(a.rgb[i + 2] - b.rgb[i + 2])
    );
    if (step > 0) pixels += 1;
    if (step > maxStep) maxStep = step;
  }
  return { sameSize: true, pixels, maxStep };
}

/** Summed-area table of the page's grey levels: the mean of any rectangle in four look-ups. */
function greySums(image) {
  const stride = image.width + 1;
  const sums = new Float64Array(stride * (image.height + 1));
  for (let y = 0; y < image.height; y += 1) {
    let rowSum = 0;
    for (let x = 0; x < image.width; x += 1) {
      const i = (y * image.width + x) * 3;
      rowSum += (image.rgb[i] * 299 + image.rgb[i + 1] * 587 + image.rgb[i + 2] * 114) / 1000;
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + rowSum;
    }
  }
  return (left, top, right, bottom) => {
    const [x0, y0] = [Math.max(0, left), Math.max(0, top)];
    const [x1, y1] = [Math.min(image.width, right), Math.min(image.height, bottom)];
    if (x1 <= x0 || y1 <= y0) return 255;
    const total =
      sums[y1 * stride + x1] -
      sums[y0 * stride + x1] -
      sums[y1 * stride + x0] +
      sums[y0 * stride + x0];
    return total / ((x1 - x0) * (y1 - y0));
  };
}

/** The smallest difference in ink between a cell of one picture and the same cell of the other, nudged up to `slack` pixels. */
function cellGap(meanA, meanB, x, y, cell, slack) {
  const mine = meanA(x, y, x + cell, y + cell);
  let best = 255;
  for (let dy = -slack; dy <= slack && best > 0; dy += 1) {
    for (let dx = -slack; dx <= slack; dx += 1) {
      best = Math.min(best, Math.abs(mine - meanB(x + dx, y + dy, x + cell + dx, y + cell + dy)));
    }
  }
  return best;
}

/**
 * The "would a reader see it" comparison. Two engines never agree pixel for
 * pixel (each has its own anti-aliasing and font rasteriser, and each may
 * place a picture a pixel or two differently), so the page is cut into cells
 * and the AMOUNT OF INK in each cell is compared: a cell counts as different
 * when its mean grey differs by more than `levels`, even after the other
 * picture's cell is nudged by up to `slack` pixels in any direction – and it
 * must be so in both directions. A word, a line or a box that one picture has
 * and the other has not moves a cell by far more than that; a softer edge or
 * a one-pixel shift does not. `masks` are rectangles (pixels) left out.
 * `peak` is the largest difference found anywhere, flagged or not.
 */
export function perceptualDiff(a, b, { cell, levels, slack = 0, masks = [] }) {
  if (a.width !== b.width || a.height !== b.height) {
    return { sameSize: false, cells: -1, pixels: -1, peak: 255, image: null };
  }
  const [meanA, meanB] = [greySums(a), greySums(b)];
  const masked = (x, y) =>
    masks.some((m) => x + cell > m.x && x < m.x + m.width && y + cell > m.y && y < m.y + m.height);
  const marked = Buffer.from(a.rgb);
  let [cells, pixels, peak] = [0, 0, 0];
  for (let y = 0; y < a.height; y += cell) {
    for (let x = 0; x < a.width; x += cell) {
      if (masked(x, y)) continue;
      const gap = Math.min(
        cellGap(meanA, meanB, x, y, cell, slack),
        cellGap(meanB, meanA, x, y, cell, slack)
      );
      peak = Math.max(peak, gap);
      if (gap <= levels) continue;
      cells += 1;
      pixels += paintCell(marked, a, b, x, y, cell);
    }
  }
  return {
    sameSize: true,
    cells,
    pixels,
    peak: Math.round(peak),
    image: cells === 0 ? null : picture(a.width, a.height, marked),
  };
}

/** Tints one differing cell red on the evidence picture; returns its differing pixels. */
function paintCell(marked, a, b, left, top, cell) {
  let pixels = 0;
  for (let y = top; y < Math.min(top + cell, a.height); y += 1) {
    for (let x = left; x < Math.min(left + cell, a.width); x += 1) {
      const i = (y * a.width + x) * 3;
      if (Math.abs(a.rgb[i] - b.rgb[i]) > 32) pixels += 1;
      marked[i] = 255;
      marked[i + 1] = Math.round(Math.min(a.rgb[i + 1], b.rgb[i + 1]) / 2);
      marked[i + 2] = Math.round(Math.min(a.rgb[i + 2], b.rgb[i + 2]) / 2);
    }
  }
  return pixels;
}
