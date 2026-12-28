// Part 1 of the Mac app's notices: Electron, and every library of the Mac text-recognition bundle.
// The libraries, versions and licences are read from the bundle's own pinned list
// (scripts/mac/tesseract-mac.json), so a new Tesseract cannot ship with the old one's notices; the
// texts beside this file (texts/mac/) are copied from the packages by
// `node scripts/mac/tesseract-bundle.mjs --refresh-texts`.

import { readLock } from '../mac/tesseract-bundle.mjs';

/** Names readers know, where the package is called something else. */
const NAMES = {
  tesseract: 'Tesseract OCR',
  'lz4-c': 'LZ4',
  libcxx: 'LLVM libc++',
  'llvm-openmp': 'LLVM OpenMP',
  'libxml2-16': 'libxml2',
};

const ELECTRON = {
  name: 'Electron (with Chromium and Node.js)',
  version: 'from node_modules/electron',
  licence: 'MIT; Chromium and Node.js under their own licences',
  files: 'Contents/MacOS, Contents/Frameworks',
  source: 'https://github.com/electron/electron',
  statement:
    'The licence texts of Electron, Chromium and every library Chromium includes ship in this folder as LICENSE.electron.txt and LICENSES.chromium.html.',
};

const MODELS = {
  name: 'Tesseract language data (eng and osd models, configs, glyphless font pdf.ttf)',
  licence: 'Apache-2.0',
  files: 'tesseract-mac/tessdata/',
  source: 'https://github.com/tesseract-ocr/tessdata_fast (tag 4.1.0)',
  statement: 'mac/tesseract',
};

function component(pkg) {
  return {
    name: `${NAMES[pkg.name] ?? pkg.name} ${pkg.version}`,
    licence: pkg.licence,
    files: pkg.files.map((file) => `tesseract-mac/${file}`).join(', '),
    source: `${pkg.home} (Mac builds: https://conda-forge.org)`,
    statement: `mac/${pkg.name}`,
  };
}

/** The shape bundled.json has for Windows. `windows` lends the hand-written npm notes. */
export function macBundled(windows) {
  const libraries = [...readLock().packages].sort((a, b) =>
    a.name === 'tesseract' ? -1 : b.name === 'tesseract' ? 1 : 0
  );
  return {
    components: [ELECTRON, component(libraries[0]), MODELS, ...libraries.slice(1).map(component)],
    packagesWithoutLicenceFile: windows.packagesWithoutLicenceFile,
  };
}
