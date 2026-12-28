/**
 * The installer's two pictures, as data: what each one is, where the Legion
 * logo sits in it, and the bitmap NSIS reads. Pure (no Electron), so the
 * sizes, the colours and the bytes are tested; make-installer-art.mjs does the
 * drawing.
 *
 * WHY BMP, AND WHY THESE SIZES. NSIS's Modern UI shows only Windows bitmaps:
 * the sidebar on the finish page (and the uninstaller's welcome page) is
 * 164x314, the header on the pages between is 150x57, and a picture of another
 * size is stretched. 24-bit, uncompressed, rows stored bottom-up – the plain
 * form every NSIS version loads.
 *
 * WHY THE COLOURS ARE READ, NOT WRITTEN. The paper and the maroon come out of
 * resources/brand/logo_light.svg itself, so a redrawn logo brings its own
 * colours and nothing here can drift from it.
 */

/** NSIS Modern UI picture sizes, in pixels at 100% scaling. */
export const ART = {
  sidebar: { file: 'build/installerSidebar.bmp', width: 164, height: 314 },
  header: { file: 'build/installerHeader.bmp', width: 150, height: 57 },
};

/** The logo file the pictures are made from (white paper, maroon and black ink). */
export const LOGO = 'resources/brand/logo_light.svg';

const NAMED = { white: [255, 255, 255], black: [0, 0, 0] };

/** "#66023C" or "white" → [r, g, b]; null for "none" or anything else. */
export function parseColour(value) {
  const named = NAMED[value.toLowerCase()];
  if (named !== undefined) return named;
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex === null) return null;
  const n = Number.parseInt(hex[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * The logo's paper (its full-size background rectangle) and its brand colour
 * (the first fill that is neither white nor black). Throws when either is
 * missing, so a redrawn logo fails here instead of shipping grey pictures.
 */
export function brandColours(svgText) {
  const paperFill = /<path d="M(\d+) 0H0V(\d+)H\1V0Z" fill="([^"]+)"/.exec(svgText)?.[3];
  const paper = paperFill === undefined ? null : parseColour(paperFill);
  const fills = [...svgText.matchAll(/fill="([^"]+)"/g)].map((match) => parseColour(match[1]));
  const brand = fills.find(
    (rgb) => rgb !== null && rgb.some((channel) => channel !== rgb[0]) // not white, black or grey
  );
  if (paper === null || brand === undefined) {
    throw new Error(`${LOGO}: could not read its paper colour and its brand colour`);
  }
  return { paper, brand };
}

/** "rgb(…)" for the canvas, from a colour read above. */
export function cssColour([r, g, b]) {
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Where each picture puts the logo and the brand band, in pixels. The logo box
 * is the space it may fill; the drawing keeps its proportions inside it.
 *
 * Sidebar: the logo on paper in the upper part, a brand-coloured band along the
 * foot – the page beside it is white, so the band is what says "Legion".
 * Header: the logo alone, against the right edge, as the header strip is white.
 */
export function layoutOf(kind) {
  const { width, height } = ART[kind];
  if (kind === 'sidebar') {
    const band = Math.round(height * 0.3);
    return {
      width,
      height,
      logo: { x: 18, y: 40, width: width - 36, height: height - band - 80, align: 'center' },
      band: { x: 0, y: height - band, width, height: band },
    };
  }
  return {
    width,
    height,
    logo: { x: 8, y: 8, width: width - 16, height: height - 16, align: 'right' },
    band: null,
  };
}

/** The drawing's size inside a box, proportions kept, placed by the box's alignment. */
export function fitInto(box, contentWidth, contentHeight) {
  const scale = Math.min(box.width / contentWidth, box.height / contentHeight);
  const width = contentWidth * scale;
  const height = contentHeight * scale;
  const free = box.width - width;
  const x = box.x + (box.align === 'right' ? free : free / 2);
  return { x, y: box.y + (box.height - height) / 2, width, height };
}

const FILE_HEADER = 14;
const INFO_HEADER = 40;

/**
 * RGBA pixels (top row first, as a canvas gives them) → a 24-bit BI_RGB BMP:
 * BGR byte order, each row padded to four bytes, rows stored bottom-up.
 */
export function encodeBmp24(width, height, rgba) {
  if (rgba.length !== width * height * 4) {
    throw new Error(`expected ${width * height * 4} RGBA bytes, got ${rgba.length}`);
  }
  const stride = Math.ceil((width * 3) / 4) * 4;
  const imageSize = stride * height;
  const offset = FILE_HEADER + INFO_HEADER;
  const out = Buffer.alloc(offset + imageSize);
  out.write('BM', 0, 'latin1');
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(offset, 10);
  out.writeUInt32LE(INFO_HEADER, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22); // positive: bottom-up
  out.writeUInt16LE(1, 26); // planes
  out.writeUInt16LE(24, 28); // bits per pixel
  out.writeUInt32LE(0, 30); // BI_RGB, no compression
  out.writeUInt32LE(imageSize, 34);
  out.writeInt32LE(2835, 38); // 72 dpi, in pixels per metre
  out.writeInt32LE(2835, 42);
  for (let row = 0; row < height; row += 1) {
    const target = offset + (height - 1 - row) * stride;
    for (let column = 0; column < width; column += 1) {
      const source = (row * width + column) * 4;
      out[target + column * 3] = rgba[source + 2];
      out[target + column * 3 + 1] = rgba[source + 1];
      out[target + column * 3 + 2] = rgba[source];
    }
  }
  return out;
}

/** The facts a BMP's headers state, for the tests and the script's own check. */
export function readBmpHeader(bytes) {
  return {
    magic: bytes.toString('latin1', 0, 2),
    fileSize: bytes.readUInt32LE(2),
    pixelOffset: bytes.readUInt32LE(10),
    infoSize: bytes.readUInt32LE(14),
    width: bytes.readInt32LE(18),
    height: bytes.readInt32LE(22),
    planes: bytes.readUInt16LE(26),
    bitsPerPixel: bytes.readUInt16LE(28),
    compression: bytes.readUInt32LE(30),
  };
}

/** The colour of one pixel of a 24-bit bottom-up BMP, counted from the top left. */
export function bmpPixel(bytes, x, y) {
  const { width, height, pixelOffset } = readBmpHeader(bytes);
  const stride = Math.ceil((width * 3) / 4) * 4;
  const at = pixelOffset + (height - 1 - y) * stride + x * 3;
  return [bytes[at + 2], bytes[at + 1], bytes[at]];
}
