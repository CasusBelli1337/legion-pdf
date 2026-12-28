/**
 * One page in, hOCR out. Spawns the real Tesseract BINARY — never tesseract.js
 * or a WASM build: the attorney's machine has cores to spare and the native binary is
 * the whole reason a 214-page scan finishes in a coffee break.
 *
 * hOCR rather than TSV because hOCR is the only output carrying a per-word
 * bounding box AND its confidence, which is exactly what the text layer needs.
 * It goes to stdout, so a run leaves one temp file (the PNG) instead of two.
 */

import { spawn as nodeSpawn } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { OCR_CANCELLED } from '@shared/types';
import { checkedDpi, checkedImagePath, checkedLanguage } from './tesseract-args';

export class OcrCancelledError extends Error {
  readonly code = OCR_CANCELLED;
  constructor(message = `${OCR_CANCELLED}: Text recognition was canceled.`) {
    super(message);
    this.name = 'OcrCancelledError';
  }
}

export class TesseractFailedError extends Error {
  readonly code = 'TESSERACT_FAILED';
  constructor(message: string) {
    super(message);
    this.name = 'TesseractFailedError';
  }
}

/** The slice of a child process this module uses — keeps mocks honest and small. */
export interface SpawnedProcess {
  /** Undefined when the program could not be started. */
  pid?: number | undefined;
  stdout: { on(event: 'data', listener: (chunk: Uint8Array) => void): unknown } | null;
  stderr: { on(event: 'data', listener: (chunk: Uint8Array) => void): unknown } | null;
  on(event: 'error', listener: (error: Error) => void): unknown;
  on(event: 'close', listener: (code: number | null) => void): unknown;
  kill(signal?: NodeJS.Signals): boolean;
}

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options: { env: NodeJS.ProcessEnv }
) => SpawnedProcess;

export interface TesseractRunRequest {
  command: string;
  imagePath: string;
  language: string;
  dpi: number;
  tessdataPrefix: string | null;
  signal?: AbortSignal | undefined;
  /** Injectable for tests; defaults to node's child_process.spawn. */
  spawn?: SpawnFn | undefined;
}

/**
 * `tesseract <image> stdout -l eng --dpi 300 hocr` — config file goes last.
 * Every variable part is checked (`tesseract-args.ts`); the installed-language
 * check happens once per run in `OcrService`, this is the shape check.
 */
export function tesseractArguments(request: TesseractRunRequest): string[] {
  return [
    checkedImagePath(request.imagePath),
    'stdout',
    '-l',
    checkedLanguage(request.language, null),
    '--dpi',
    String(checkedDpi(request.dpi)),
    'hocr',
  ];
}

/**
 * One thread per process, so "one worker" costs one core as the pool plans it.
 * Builds with OpenMP otherwise keep two to three cores busy each and finish no
 * sooner. An OpenMP-free build, like the bundled Windows one, ignores this.
 */
function environmentFor(tessdataPrefix: string | null): NodeJS.ProcessEnv {
  const environment = { ...process.env, OMP_THREAD_LIMIT: '1' };
  return tessdataPrefix === null
    ? environment
    : { ...environment, TESSDATA_PREFIX: tessdataPrefix };
}

/**
 * Below normal, so a long run gives way to whatever else the attorney is using.
 * It finishes just as soon on an idle machine. A system that refuses is no
 * reason to stop reading the page.
 */
function yieldToOtherPrograms(child: SpawnedProcess): void {
  if (child.pid === undefined) return;
  try {
    setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // The page is read at normal priority instead.
  }
}

interface Collector {
  out: string;
  err: string;
}

function collect(child: SpawnedProcess, collector: Collector): void {
  const decoder = new TextDecoder();
  child.stdout?.on('data', (chunk) => {
    collector.out += decoder.decode(chunk, { stream: true });
  });
  child.stderr?.on('data', (chunk) => {
    collector.err += decoder.decode(chunk, { stream: true });
  });
}

function describeExit(request: TesseractRunRequest, code: number | null, stderr: string): string {
  const detail = stderr.trim().split('\n').slice(-3).join(' ');
  return `Tesseract exited with code ${code} on ${request.imagePath}${detail ? `: ${detail}` : '.'}`;
}

/**
 * Run Tesseract over one PNG and resolve its hOCR. Rejects on a spawn failure,
 * a non-zero exit, or empty output — an unreadable page must never pass as a
 * page with no words on it.
 */
export function runTesseractHocr(request: TesseractRunRequest): Promise<string> {
  const spawn = request.spawn ?? (nodeSpawn as unknown as SpawnFn);
  return new Promise<string>((resolve, reject) => {
    if (request.signal?.aborted === true) {
      reject(new OcrCancelledError());
      return;
    }
    const collector: Collector = { out: '', err: '' };
    const child = spawn(request.command, tesseractArguments(request), {
      env: environmentFor(request.tessdataPrefix),
    });
    yieldToOtherPrograms(child);
    const onAbort = (): void => {
      child.kill('SIGTERM');
      reject(new OcrCancelledError());
    };
    request.signal?.addEventListener('abort', onAbort, { once: true });
    collect(child, collector);
    child.on('error', (error) => {
      request.signal?.removeEventListener('abort', onAbort);
      reject(
        new TesseractFailedError(
          `Could not start Tesseract at ${request.command}: ${error.message}`
        )
      );
    });
    child.on('close', (code) => {
      request.signal?.removeEventListener('abort', onAbort);
      if (code !== 0) {
        reject(new TesseractFailedError(describeExit(request, code, collector.err)));
        return;
      }
      if (collector.out.trim().length === 0) {
        reject(new TesseractFailedError(`Tesseract produced no hOCR for ${request.imagePath}.`));
        return;
      }
      resolve(collector.out);
    });
  });
}
