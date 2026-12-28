/**
 * Every value that reaches Tesseract's command line is checked here, at the
 * last step before the spawn, so no caller can forget.
 *
 * WHY: the language and the DPI start in the renderer. Tesseract is spawned
 * with an argument array (no shell), so nothing here can run a command, but
 * `-l ../../somewhere/file` makes Tesseract load language data from outside
 * its own folder, and an argument starting with `-` is read as a switch.
 */

import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { isAbsolute } from 'node:path';

/** `eng`, `chi_sim`, `eng+spa`: lower-case names joined by plus signs, nothing else. */
const LANGUAGE_SHAPE = /^[a-z_]{2,20}(\+[a-z_]{2,20}){0,7}$/;
const TRAINED_DATA = /^([a-z_]{2,20})\.traineddata$/;

/** Below 70 Tesseract guesses its own DPI; above 1200 a letter page is over 130 megapixels. */
export const MIN_DPI = 70;
export const MAX_DPI = 1200;

export class OcrArgumentError extends RangeError {
  readonly code = 'OCR_BAD_ARGUMENT';
  constructor(message: string) {
    super(message);
    this.name = 'OcrArgumentError';
  }
}

type ListDirectory = (directory: string) => string[];

/**
 * The languages in a tessdata folder, or null when the folder is not known
 * (a developer's Tesseract from the PATH finds its own data).
 */
export function installedLanguages(
  tessdataPrefix: string | null,
  list: ListDirectory = readdirSync
): string[] | null {
  if (tessdataPrefix === null) return null;
  let names: string[];
  try {
    names = list(tessdataPrefix);
  } catch {
    return [];
  }
  return names.flatMap((name) => TRAINED_DATA.exec(name)?.[1] ?? []);
}

type RunTesseract = (command: string, args: string[]) => string;

const askTesseract: RunTesseract = (command, args) =>
  execFileSync(command, args, { encoding: 'utf8', timeout: 5000, windowsHide: true });

const listed = new Map<string, string[] | null>();

/**
 * The languages a Tesseract with no known data folder says it has (a
 * developer's copy from the PATH), asked once per binary. Null only when it
 * cannot be asked, and then the shape check is all there is.
 */
export function listedLanguages(
  command: string,
  run: RunTesseract = askTesseract
): string[] | null {
  const known = listed.get(command);
  if (known !== undefined) return known;
  let languages: string[] | null;
  try {
    // First line is a heading ("List of available languages in …"); the rest are names.
    languages = run(command, ['--list-langs'])
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^[a-z_]{2,20}$/.test(line));
  } catch {
    languages = null;
  }
  listed.set(command, languages);
  return languages;
}

/** The language exactly as it may be passed to `-l`. Throws on anything else. */
export function checkedLanguage(language: unknown, installed: readonly string[] | null): string {
  if (typeof language !== 'string' || !LANGUAGE_SHAPE.test(language)) {
    throw new OcrArgumentError('Text recognition needs a language name such as "eng".');
  }
  if (installed !== null) {
    const missing = language.split('+').filter((part) => !installed.includes(part));
    if (missing.length > 0) {
      throw new OcrArgumentError(
        `Legion PDF has no text recognition data for ${missing.join(', ')}.`
      );
    }
  }
  return language;
}

/** A whole number of dots per inch inside the range Tesseract can use. */
export function checkedDpi(dpi: unknown): number {
  if (typeof dpi !== 'number' || !Number.isFinite(dpi) || dpi < MIN_DPI || dpi > MAX_DPI) {
    throw new OcrArgumentError(
      `Text recognition needs a resolution between ${MIN_DPI} and ${MAX_DPI} DPI.`
    );
  }
  return Math.round(dpi);
}

/**
 * The page picture this app itself wrote: an absolute .png path. Absolute
 * also means it cannot start with `-` and be read as a switch.
 */
export function checkedImagePath(imagePath: unknown): string {
  if (
    typeof imagePath !== 'string' ||
    imagePath.includes('\0') ||
    !isAbsolute(imagePath) ||
    !/\.png$/i.test(imagePath)
  ) {
    throw new OcrArgumentError('The page picture for text recognition is not where it should be.');
  }
  return imagePath;
}
