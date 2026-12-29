import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFObjectCopier,
  PDFRawStream,
  StandardFonts,
  decodePDFRawStream,
} from 'pdf-lib';

const require = createRequire(import.meta.url);
const upng = createRequire(require.resolve('pdf-lib'))('@pdf-lib/upng').default;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// For the next release, when a picture the page hides stays out of Word (`--next`).
const HIDDEN = [
  {
    name: 'Clipped',
    size: [180, 192],
    kept: [26, 113, 191],
    hidden: [213, 15, 146],
    beside: [9, 174, 87],
  },
  {
    name: 'Covered',
    size: [420, 220],
    kept: [92, 161, 29],
    hidden: [69, 22, 209],
    beside: [239, 101, 13],
  },
  { name: 'Buried', hidden: [123, 31, 89], beside: [14, 103, 212] },
  { name: 'Off', hidden: [240, 52, 34], beside: [106, 209, 23] },
];

const sizeOf = ({ width, height }) => `${width}×${height}`;
const exactSize = (image, [width, height]) => image.width === width && image.height === height;
const rgbKey = (colour) => Buffer.from(colour).readUIntBE(0, 3);
const HIDDEN_COLOURS = new Set(HIDDEN.map(({ hidden }) => rgbKey(hidden)));

export function decodePng(bytes) {
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('Word picture is not a PNG');
  const decoded = upng.decode(bytes);
  const { width, height } = decoded;
  const frames = upng.toRGBA8(decoded);
  const rgba = Buffer.from(frames[0]);
  if (frames.length !== 1 || width < 1 || height < 1 || rgba.length !== width * height * 4) {
    throw new Error(`Unexpected PNG samples for ${width}×${height}`);
  }
  return { width, height, rgba, bytes };
}

const number = (stream, key) => stream.dict.lookup(PDFName.of(key), PDFNumber).asNumber();

function samples(stream, expected) {
  const data = decodePDFRawStream(stream).decode();
  if (data.length !== expected)
    throw new Error(`Source image expected ${expected} samples, has ${data.length}`);
  return data;
}

function sourcePixels(stream) {
  const width = number(stream, 'Width');
  const height = number(stream, 'Height');
  const bits = number(stream, 'BitsPerComponent');
  const colour = stream.dict.lookup(PDFName.of('ColorSpace'), PDFName);
  const oneBit = bits === 1 && colour === PDFName.of('DeviceGray');
  if (!oneBit && (bits !== 8 || colour !== PDFName.of('DeviceRGB'))) {
    throw new Error(`Unsupported source image ${bits}-bit ${colour}`);
  }
  const mask = stream.dict.lookupMaybe(PDFName.of('SMask'), PDFRawStream);
  const rowBytes = Math.ceil(width / 8);
  const data = samples(stream, oneBit ? rowBytes * height : width * height * 3);
  const alpha = mask ? samples(mask, width * height) : Buffer.alloc(width * height, 255);
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const x = i % width;
    const bit = (data[Math.floor(i / width) * rowBytes + (x >> 3)] >> (7 - (x % 8))) & 1;
    const rgb = oneBit ? [bit * 255, bit * 255, bit * 255] : data.subarray(i * 3, i * 3 + 3);
    rgba.set(rgb, i * 4);
    rgba[i * 4 + 3] = alpha[i];
  }
  return { width, height, rgba };
}

/** The control contains the exact source XObject, including its mask, without any nearby ink. */
async function writeControl(source, image, size, file) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([612, 792]);
  const copy = PDFObjectCopier.for(source.context, pdf.context);
  const picture = pdf.context.register(copy.copy(image));
  page.node.setXObject(PDFName.of('Picture'), picture);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  // Real text outside the image area keeps the control on the typed path instead of OCR.
  page.drawText('Clover Fen picture encoder control', { x: 72, y: 710, size: 12, font });
  const [width, height] = size;
  const drawing = `q ${width / 10} 0 0 ${height / 10} 72 450 cm /Picture Do Q`;
  page.node.addContentStream(pdf.context.register(pdf.context.stream(drawing)));
  await writeFile(file, await pdf.save());
}

/** Each picture of the fixture alone on a page, in the order the fixture draws them. */
export async function pictureControls(bytes, fileFor) {
  const pdf = await PDFDocument.load(bytes);
  const images = pdf.getPage(0).node.Resources().lookup(PDFName.XObject, PDFDict);
  return Promise.all(
    images.keys().map(async (key) => {
      const name = key.decodeText();
      const stream = images.lookup(key, PDFRawStream);
      const source = sourcePixels(stream);
      const size = [source.width, source.height];
      const file = fileFor(name);
      await writeControl(pdf, stream, size, file);
      return { name, size, source, file };
    })
  );
}

export const fingerprint = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The fixture's placements are in page order, from top to bottom. */
export function checkUntouched(placed, controls, released, check) {
  for (const [index, { name, size, source, media }] of controls.entries()) {
    const picture = placed[index];
    const label = `picture ${name}`;
    check(
      picture && exactSize(picture, size),
      `${label} resolution (${picture ? sizeOf(picture) : 'missing'} vs ${size.join('×')})`
    );
    check(picture?.rgba.equals(source.rgba), `${label} decoded pixels equal the source`);
    check(
      media && picture?.bytes.equals(media),
      `${label} media bytes equal the built-app control`
    );
    check(
      picture && fingerprint(picture.bytes) === released?.[index],
      `${label} media bytes equal what 0.10.2 wrote`
    );
  }
}

function contains({ rgba }, [r, g, b], visibleOnly = false) {
  for (let i = 0; i < rgba.length; i += 4) {
    if (visibleOnly && rgba[i + 3] === 0) continue;
    if (rgba[i] === r && rgba[i + 1] === g && rgba[i + 2] === b) return true;
  }
  return false;
}

function auditPalette({ rgba }, colour) {
  // Each retained region of the source fixture has exactly one RGB colour.
  const visible = rgbKey(colour);
  let foreign = 0;
  let hidden = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const rgb = rgba.readUIntBE(i, 3);
    if (rgba[i + 3] === 0) {
      if (HIDDEN_COLOURS.has(rgb)) hidden += 1;
    } else if (rgb !== visible) {
      foreign += 1;
    }
  }
  return { foreign, hidden };
}

export function checkHidden(media, check) {
  for (const { name, size, kept, hidden, beside } of HIDDEN) {
    if (size) {
      const pictures = media.filter((image) => contains(image, kept, true));
      check(
        pictures.length === 1 && exactSize(pictures[0], size),
        `hidden ${name} keeps native visible pixels (${pictures.map(sizeOf).join(', ') || 'missing'} vs ${size.join('×')})`
      );
      const [picture] = pictures;
      const palette = picture ? auditPalette(picture, kept) : null;
      check(
        pictures.length === 1 && palette.foreign === 0 && palette.hidden === 0,
        `hidden ${name} pixel palette (${palette ? `${palette.foreign} foreign visible pixels, ${palette.hidden} hidden RGB pixels under zero alpha` : 'missing picture'})`
      );
    }
    // Check the stored RGB even when alpha is zero, where a decoder still exposes the colour.
    check(
      !media.some((image) => contains(image, hidden)),
      `hidden ${name} ${kept ? 'covered pixels' : 'picture'} absent from all media`
    );
    check(
      !media.some((image) => contains(image, beside)),
      `hidden ${name} neighbouring ink absent from all media`
    );
  }
}
