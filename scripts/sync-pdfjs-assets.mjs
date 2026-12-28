/**
 * Copy pdf.js's decoder/font assets into the renderer's public dir so they
 * ship inside the app. Without them every JBIG2/JPX scan — which is to say
 * every Acrobat-scanned court filing — renders as a white page
 * ("Ensure that the `wasmUrl` API parameter is provided").
 *
 * Runs before dev and build (see package.json pre-scripts) and before every
 * test run (scripts/test-setup.mjs, vitest's globalSetup: tests draw pages with
 * these fonts). Idempotent; a folder already in place is left alone, so a test
 * run never rewrites a font another run is reading. Fails loudly if the copy
 * comes up short.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'node_modules/pdfjs-dist');
const TARGET = join(ROOT, 'src/public/pdfjs');

const DIRS = ['wasm', 'cmaps', 'standard_fonts'];

/** True when every file of `from` is in `to` at the same size. */
function inPlace(from, to) {
  if (!existsSync(to)) return false;
  return readdirSync(from).every((name) => {
    const copy = join(to, name);
    return existsSync(copy) && statSync(copy).size === statSync(join(from, name)).size;
  });
}

/** Copies what is missing and checks the result; returns what it says on success. */
export function syncPdfjsAssets() {
  if (!existsSync(SOURCE)) throw new Error(`pdfjs-dist not installed at ${SOURCE}`);
  mkdirSync(TARGET, { recursive: true });

  for (const dir of DIRS) {
    const from = join(SOURCE, dir);
    const to = join(TARGET, dir);
    if (!inPlace(from, to)) cpSync(from, to, { recursive: true });
    const copied = readdirSync(to).length;
    const expected = readdirSync(from).length;
    if (copied !== expected || copied === 0) {
      throw new Error(`pdfjs asset copy short for ${dir}: ${copied}/${expected}`);
    }
  }

  const wasm = readdirSync(join(TARGET, 'wasm')).filter((f) => f.endsWith('.wasm'));
  if (!wasm.includes('jbig2.wasm') || !wasm.includes('openjpeg.wasm')) {
    throw new Error(`decoder wasm missing after copy: found [${wasm.join(', ')}]`);
  }
  return `OK — pdfjs assets synced (${DIRS.join(', ')}; ${wasm.length} wasm)`;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(`${syncPdfjsAssets()}\n`);
}
