/**
 * A PDF that opens but holds a part that is not what a PDF must hold (red team
 * round 5 fuzzing: about 15 of 320 mutated files). A tool that reaches the part
 * gets pdf-lib's own complaint; the attorney must get one plain sentence.
 */

import { PDFDocument, PDFName, PDFNumber } from 'pdf-lib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flattenAnnotations, rotatePages } from '@core/ops';
import { plainFailure, plainSentence } from '@shared/plain-error-text';
import { PlainFileError, toPlainToolError } from './plain-file-error';

const FILE = '/matters/Ashford/Exhibit 4.pdf';
const SENTENCE = plainSentence('damagedInside', { filePath: FILE });

/** One page whose `key` entry is a bare number instead of what the PDF format asks for. */
async function pdfWithBroken(key: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]).drawText('Declaration of Daniel R. Ashford');
  doc.getPage(0).node.set(PDFName.of(key), PDFNumber.of(7));
  return doc.save();
}

async function failureOf(work: () => Promise<unknown>): Promise<Error> {
  try {
    await work();
  } catch (error) {
    return error as Error;
  }
  throw new Error('The broken fixture did not fail; the test proves nothing.');
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('a tool on a PDF that is damaged inside', () => {
  it('says so in one sentence that names the file', () => {
    expect(SENTENCE).toBe(
      '“Exhibit 4.pdf” is damaged in a way Legion PDF cannot repair, so this tool could not ' +
        'work on it. Nothing was changed. Ask the sender for a fresh copy.'
    );
  });

  it.each([
    ['rotate', 'Resources', (bytes: Uint8Array) => rotatePages(bytes, { pages: [1], degrees: 90 })],
    ['flatten', 'Annots', (bytes: Uint8Array) => flattenAnnotations(bytes, {})],
  ] as const)('%s over a broken /%s', async (_tool, key, run) => {
    const bytes = await pdfWithBroken(key);
    const raw = await failureOf(() => run(bytes));
    expect(raw.message).toMatch(/^Expected instance of/);

    const plain = toPlainToolError(raw, { filePath: FILE });

    expect(plain).toBeInstanceOf(PlainFileError);
    expect((plain as PlainFileError).kind).toBe('damagedInside');
    expect((plain as PlainFileError).message).toBe(SENTENCE);
  });

  it('reads the same failure as text that crossed the IPC bridge', async () => {
    const raw = await failureOf(async () =>
      rotatePages(await pdfWithBroken('Resources'), { pages: [1], degrees: 90 })
    );
    const crossed = new Error(`Error invoking remote method 'ops:rotate': Error: ${raw.message}`);
    expect(plainFailure(crossed)?.kind).toBe('damagedInside');
    expect(plainFailure(crossed)?.sentence).toMatch(
      /^That file is damaged in a way Legion PDF cannot repair/
    );
  });

  it('a TypeError raised inside pdf-lib is the file, not the app', async () => {
    const doc = await PDFDocument.load(await pdfWithBroken('Contents'));
    const raw = await failureOf(async () => doc.getPage(0).drawText('x'));
    expect(raw).toBeInstanceOf(TypeError);

    const plain = toPlainToolError(raw, { filePath: FILE });

    expect((plain as PlainFileError).message).toBe(SENTENCE);
  });

  it('a TypeError raised by the app itself stays a TypeError', () => {
    const bug = new TypeError("Cannot read properties of undefined (reading 'pages')");
    expect(toPlainToolError(bug, { filePath: FILE })).toBe(bug);
  });

  it('the same structure fault while a file is being opened is the open sentence', async () => {
    const raw = await failureOf(async () =>
      rotatePages(await pdfWithBroken('Resources'), { pages: [1], degrees: 90 })
    );
    expect(plainFailure(raw, { parsing: true })?.kind).toBe('damaged');
  });

  it('leaves a failure the app already worded alone', () => {
    const own = new Error('Page 9 is not in this document (it has 4 pages).');
    expect(toPlainToolError(own, { filePath: FILE })).toBe(own);
  });
});
