// The other PDF readers: each draws one page of a file to raw pixels, either at
// a resolution or at an exact pixel size (the size the app showed the page at).
// Every reader is asked for the crop box, which is what the app shows.
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { picture, readPnm } from './pixels.mjs';
import { run } from './tools.mjs';

const PYMUPDF_DRAW = `
import sys, pymupdf
source, number, out, mode, a, b = sys.argv[1:7]
page = pymupdf.open(source)[int(number) - 1]
if mode == "size":
    matrix = pymupdf.Matrix(float(a) / page.rect.width, float(b) / page.rect.height)
else:
    matrix = pymupdf.Matrix(float(a) / 72, float(a) / 72)
page.get_pixmap(matrix=matrix, alpha=False).save(out)
`;

const sizeArgs = (want, bySize, byDpi) => (want.dpi === undefined ? bySize : byDpi);

function poppler(tools) {
  return (pdf, number, want, stem) => {
    const scale = sizeArgs(
      want,
      ['-scale-to-x', String(want.width), '-scale-to-y', String(want.height)],
      ['-r', String(want.dpi)]
    );
    run(tools.pdftoppm, [
      '-cropbox',
      '-f',
      String(number),
      '-l',
      String(number),
      '-singlefile',
      ...scale,
      pdf,
      stem,
    ]);
    return `${stem}.ppm`;
  };
}

function ghostscript(tools) {
  return (pdf, number, want, stem) => {
    const scale = sizeArgs(
      want,
      [`-g${want.width}x${want.height}`, '-dPDFFitPage'],
      [`-r${want.dpi}`]
    );
    const page = [`-dFirstPage=${number}`, `-dLastPage=${number}`];
    run(tools.gs, [
      '-q',
      '-dNOPAUSE',
      '-dBATCH',
      '-dSAFER',
      '-dUseCropBox',
      '-sDEVICE=ppmraw',
      ...page,
      ...scale,
      `-sOutputFile=${stem}.ppm`,
      pdf,
    ]);
    return `${stem}.ppm`;
  };
}

function mupdf(tools) {
  return (pdf, number, want, stem) => {
    if (tools.mutool !== null) {
      const scale = sizeArgs(
        want,
        ['-w', String(want.width), '-h', String(want.height)],
        ['-r', String(want.dpi)]
      );
      run(tools.mutool, ['draw', '-q', '-o', `${stem}.ppm`, ...scale, pdf, String(number)]);
    } else {
      const [mode, a, b] = sizeArgs(want, ['size', want.width, want.height], ['dpi', want.dpi, 0]);
      run(tools.pymupdf, [
        '-c',
        PYMUPDF_DRAW,
        pdf,
        String(number),
        `${stem}.ppm`,
        mode,
        String(a),
        String(b),
      ]);
    }
    return `${stem}.ppm`;
  };
}

/** A reader's picture is at most two pixels off the asked size (rounding); trim or pad it to fit. */
function fitTo(image, width, height) {
  if (image.width === width && image.height === height) return image;
  if (Math.abs(image.width - width) > 2 || Math.abs(image.height - height) > 2) return image;
  const rgb = Buffer.alloc(width * height * 3, 255);
  const columns = Math.min(width, image.width);
  for (let y = 0; y < Math.min(height, image.height); y += 1) {
    image.rgb.copy(rgb, y * width * 3, y * image.width * 3, (y * image.width + columns) * 3);
  }
  return picture(width, height, rgb);
}

/**
 * The readers on this machine, poppler first. `draw(pdf, pageNumber, want)`
 * takes `{ dpi }` or `{ width, height }` and returns a picture, or null when
 * the reader produced nothing.
 */
export function readersFor(tools, scratchDir) {
  mkdirSync(scratchDir, { recursive: true });
  const available = [
    ['poppler', tools.pdftoppm !== null, poppler],
    ['ghostscript', tools.gs !== null, ghostscript],
    ['mupdf', tools.mutool !== null || tools.pymupdf !== null, mupdf],
  ].filter(([, present]) => present);
  let serial = 0;
  return available.map(([name, , make]) => {
    const drawTo = make(tools);
    return {
      name,
      draw(pdf, number, want) {
        serial += 1;
        const stem = path.join(scratchDir, `${name}-${serial}`);
        try {
          const image = readPnm(readFileSync(drawTo(pdf, number, want, stem)));
          return want.dpi === undefined ? fitTo(image, want.width, want.height) : image;
        } catch {
          return null;
        } finally {
          rmSync(`${stem}.ppm`, { force: true });
        }
      },
    };
  });
}
