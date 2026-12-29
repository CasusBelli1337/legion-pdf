// Deterministic Letter PDFs for the built-app Word gate.
import { writeFile } from 'node:fs/promises';
import { PDFDocument, PDFHexString, PDFName, StandardFonts } from 'pdf-lib';

const FIXTURES = new URL('../fixtures/word-export/', import.meta.url);
const EPOCH = new Date('2000-01-01T00:00:00Z');
const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];

async function sheet() {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.setCreationDate(EPOCH);
  pdf.setModificationDate(EPOCH);
  return pdf;
}

function place(name, [x, y, width, height]) {
  return `q ${width} 0 0 ${height} ${x} ${y} cm /${name} Do Q`;
}

function text(value, x, y) {
  return `BT /F 12 Tf ${x} ${y} Td (${value}) Tj ET`;
}

function pixels(width, height, channels, colour) {
  const samples = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      samples.set(colour(x, y), (y * width + x) * channels);
    }
  }
  return samples;
}

function image(pdf, width, height, samples, options = {}) {
  return pdf.context.register(
    pdf.context.flateStream(samples, {
      Type: 'XObject',
      Subtype: 'Image',
      Width: width,
      Height: height,
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: 8,
      ...options,
    })
  );
}

async function page(pdf, XObject, drawing, Properties = {}) {
  const { context } = pdf;
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([612, 792]);
  page.node.set(PDFName.Resources, context.obj({ Font: { F: font.ref }, XObject, Properties }));
  page.node.set(PDFName.Contents, context.register(context.stream(drawing.join('\n'))));
}

async function visibleFixture() {
  const pdf = await sheet();
  const Wide = image(
    pdf,
    1000,
    500,
    pixels(1000, 500, 3, (x, y) => [30 + (x % 179), 50 + (y % 177), 20 + ((x ^ y) % 211)])
  );
  const Rounded = image(
    pdf,
    256,
    144,
    pixels(256, 144, 3, (x, y) => [199, (x + y) % 256, 111])
  );
  // The last byte of each row has three padding bits, outside the picture.
  const mono = pixels(12, 61, 1, (x, y) => [(x + y) % 2 === 0 ? 0xcc : 0x33]);
  const Mono = image(pdf, 93, 61, mono, { ColorSpace: 'DeviceGray', BitsPerComponent: 1 });
  const SMask = image(
    pdf,
    120,
    72,
    pixels(120, 72, 1, (x) => [[0, 85, 170, 255][Math.floor(x / 30)]]),
    { ColorSpace: 'DeviceGray' }
  );
  const Alpha = image(
    pdf,
    120,
    72,
    pixels(120, 72, 3, (x, y) => (x < 30 ? BLACK : y < 36 ? [255, 0, 255] : [0, 255, 255])),
    { SMask }
  );
  await page(pdf, { Wide, Rounded, Mono, Alpha }, [
    text('Larkspur Vale Studio submits these fictional design samples', 72, 710),
    place('Wide', [72, 550, 120, 60]),
    text('Detail alongside', 193, 576),
    text('Ink over artwork', 78, 572),
    // Less than one hundredth of a source pixel is inside either rounded edge.
    `q 72.001 412 127.998 72 re W n ${place('Rounded', [72, 412, 128, 72])} Q`,
    place('Mono', [72, 282, 93, 61]),
    place('Alpha', [72, 150, 120, 72]),
  ]);
  return pdf;
}

function fill(colour, rect) {
  return `q ${colour.map((channel) => (channel / 255).toFixed(8)).join(' ')} rg ${rect.join(' ')} re f Q`;
}

// Sentinel colours are all distinct, so each lost boundary can be identified in the Word media.
const HIDDEN_PICTURES = [
  {
    name: 'Clipped',
    size: [360, 192],
    at: [72, 550, 108, 57.6],
    visible: [26, 113, 191],
    hidden: [213, 15, 146],
    beside: [9, 174, 87],
  },
  {
    name: 'Covered',
    size: [420, 220],
    at: [72, 430, 126, 66],
    visible: [92, 161, 29],
    hidden: [69, 22, 209],
    beside: [239, 101, 13],
  },
  {
    name: 'Buried',
    size: [308, 164],
    at: [72, 310, 92.4, 49.2],
    hidden: [123, 31, 89],
    beside: [14, 103, 212],
  },
  {
    name: 'Off',
    size: [276, 140],
    at: [72, 190, 82.8, 42],
    hidden: [240, 52, 34],
    beside: [106, 209, 23],
  },
];

function hiddenPixel({ name, size: [width], visible, hidden }, x) {
  if (name === 'Clipped' && x < width / 2) return visible;
  if (name === 'Covered' && (x < width / 4 || x >= (3 * width) / 4)) return visible;
  return hidden;
}

function hiding(name, drawing, [x, y, width, height]) {
  switch (name) {
    case 'Clipped':
      return `q ${x} ${y} ${width / 2} ${height} re W n ${drawing} Q`;
    case 'Covered':
      return `${drawing} ${fill(WHITE, [x + width / 4, y - 1, width / 2, height + 2])}`;
    case 'Buried':
      return `${drawing} ${fill(WHITE, [x - 1, y - 1, width + 2, height + 2])}`;
    case 'Off':
      return `/OC /Draft BDC ${drawing} EMC`;
    default:
      throw new Error(`No concealment specified for ${name}`);
  }
}

async function hiddenFixture() {
  const pdf = await sheet();
  const { context } = pdf;
  const Draft = context.register(
    context.obj({ Type: 'OCG', Name: PDFHexString.fromText('Draft plate') })
  );
  pdf.catalog.set(PDFName.of('OCProperties'), context.obj({ OCGs: [Draft], D: { OFF: [Draft] } }));
  const XObject = {};
  const drawing = [
    text('Clover Fen Workshop supplied four fictional exhibits for this index', 72, 710),
  ];
  for (const spec of HIDDEN_PICTURES) {
    const {
      name,
      size: [width, height],
      at: [x, y, w, h],
      beside,
    } = spec;
    XObject[name] = image(
      pdf,
      width,
      height,
      pixels(width, height, 3, (col) => hiddenPixel(spec, col))
    );
    drawing.push(hiding(name, place(name, spec.at), spec.at));
    const edge = name === 'Clipped' ? x + w / 2 : x + w;
    drawing.push(fill(beside, [edge, y, 12, h]));
    drawing.push(text(`${name} plate`, 250, y + 10));
  }
  await page(pdf, XObject, drawing, { Draft });
  return pdf;
}

for (const [name, make] of [
  ['pictures-visible.pdf', visibleFixture],
  ['pictures-hidden.pdf', hiddenFixture],
]) {
  await writeFile(new URL(name, FIXTURES), await (await make()).save());
}
