/**
 * Where is Tesseract? Three answers, tried in this order:
 *
 *   1. `LIBRARIUS_TESSERACT_PATH` — an explicit override. If it is set and
 *      wrong we fail loudly; silently ignoring an override is how a machine
 *      ends up OCR'ing with a binary nobody chose.
 *   2. The bundle shipped beside the app (`resources/tesseract-win` on
 *      Windows, `resources/tesseract-mac` on a Mac, `resources/tesseract-linux`
 *      for development). The dev tree
 *      and a packaged install put that directory in different places, so both
 *      layouts are checked.
 *   3. Plain `tesseract` on the PATH — the developer fallback, never used by
 *      an installed copy.
 *
 * No filesystem access of its own: `exists` is injected, so resolution is a
 * pure function and fully unit-testable.
 */

import { join } from 'node:path';

export type TesseractSource = 'env' | 'bundled' | 'path';

export interface TesseractLocation {
  /** What to spawn: an absolute path, or bare `tesseract` from the PATH. */
  command: string;
  source: TesseractSource;
  /** Set as TESSDATA_PREFIX when the bundle carries its own language data. */
  tessdataPrefix: string | null;
}

export interface ResolveTesseractOptions {
  platform: NodeJS.Platform;
  /** Electron's `app.isPackaged` — dev and installed layouts differ. */
  isPackaged: boolean;
  /** `process.resourcesPath` of the installed app. */
  resourcesPath: string;
  /** Repo root in development (`app.getAppPath()`). */
  appRoot: string;
  /** Raw value of LIBRARIUS_TESSERACT_PATH, if the user set one. */
  envPath?: string | undefined;
  exists(candidate: string): boolean;
}

/** Thrown when an explicit override points at nothing. Never falls back. */
export class TesseractNotFoundError extends Error {
  readonly code = 'TESSERACT_NOT_FOUND';
  constructor(message: string) {
    super(message);
    this.name = 'TesseractNotFoundError';
  }
}

/** One platform's bundle: its folder beside the app, and the program inside that folder. */
interface TesseractBundle {
  directory: string;
  program: string;
}

/**
 * The Mac's program looks for its libraries in `../lib`, so it keeps the bin/lib layout
 * (scripts/mac/tesseract-bundle.mjs).
 */
export const TESSERACT_BUNDLES: Record<'win32' | 'darwin' | 'other', TesseractBundle> = {
  win32: { directory: 'tesseract-win', program: 'tesseract.exe' },
  darwin: { directory: 'tesseract-mac', program: 'bin/tesseract' },
  other: { directory: 'tesseract-linux', program: 'tesseract' },
};

function bundleFor(platform: NodeJS.Platform): TesseractBundle {
  return platform === 'win32' || platform === 'darwin'
    ? TESSERACT_BUNDLES[platform]
    : TESSERACT_BUNDLES.other;
}

/** Packaged first when packaged, dev tree first otherwise — both are tried. */
function bundleRoots(options: ResolveTesseractOptions): string[] {
  const { directory } = bundleFor(options.platform);
  const packaged = join(options.resourcesPath, directory);
  const development = join(options.appRoot, 'resources', directory);
  return options.isPackaged ? [packaged, development] : [development, packaged];
}

function tessdataIn(root: string, exists: (candidate: string) => boolean): string | null {
  const tessdata = join(root, 'tessdata');
  return exists(tessdata) ? tessdata : null;
}

function fromEnvironment(options: ResolveTesseractOptions): TesseractLocation | null {
  const envPath = options.envPath?.trim();
  if (envPath === undefined || envPath.length === 0) return null;
  if (!options.exists(envPath)) {
    throw new TesseractNotFoundError(
      `LIBRARIUS_TESSERACT_PATH points at ${envPath}, which does not exist.`
    );
  }
  return { command: envPath, source: 'env', tessdataPrefix: null };
}

function fromBundle(options: ResolveTesseractOptions): TesseractLocation | null {
  for (const root of bundleRoots(options)) {
    const command = join(root, bundleFor(options.platform).program);
    if (options.exists(command)) {
      return { command, source: 'bundled', tessdataPrefix: tessdataIn(root, options.exists) };
    }
  }
  return null;
}

/** The binary this machine will run, and the language data that goes with it. */
export function resolveTesseract(options: ResolveTesseractOptions): TesseractLocation {
  const found = fromEnvironment(options) ?? fromBundle(options);
  if (found !== null) return found;
  // An installed copy runs only the Tesseract it shipped with. A bare name is
  // looked for in the current folder first, which is the opened document's.
  if (options.isPackaged) {
    throw new TesseractNotFoundError(
      'Text recognition is missing from this copy of Legion PDF. Install Legion PDF again to put it back.'
    );
  }
  return { command: 'tesseract', source: 'path', tessdataPrefix: null };
}
