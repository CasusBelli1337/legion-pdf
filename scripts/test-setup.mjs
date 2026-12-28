/**
 * Vitest's globalSetup, for every test run (`npm test`, `npx vitest run <paths>`,
 * `npm run test:word`, CI): the pdf.js fonts and decoders the tests draw pages
 * with must be in src/public/pdfjs, which a fresh checkout does not have. Once
 * per run, before any test file loads; a no-op when they are already there.
 */
import { syncPdfjsAssets } from './sync-pdfjs-assets.mjs';

export default function setup() {
  syncPdfjsAssets();
}
