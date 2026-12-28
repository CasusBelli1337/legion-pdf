/**
 * The plain-error table, row by row: what each failure looks like when it
 * happens (a live Node error with its code, or the text the IPC bridge leaves),
 * and the one sentence the attorney reads instead.
 */

import { describe, expect, it } from 'vitest';
import { plainFailure, plainSentence } from './plain-error-text';
import { PLAIN_ERRORS, type PlainErrorKind } from './plain-errors';

function nodeError(code: string, message: string): Error {
  return Object.assign(new Error(`${code}: ${message}`), { code });
}

function viaIpc(channel: string, inner: string): Error {
  return new Error(`Error invoking remote method '${channel}': ${inner}`);
}

const EXHIBIT = 'C:\\Matters\\Ashford\\Exhibit 4.pdf';

/** One real-shaped failure per row, as each side of the app meets it. */
const CASES: ReadonlyArray<{ kind: PlainErrorKind; error: unknown; path?: string }> = [
  { kind: 'notFound', error: nodeError('ENOENT', `no such file or directory, open '${EXHIBIT}'`) },
  {
    kind: 'notFound',
    error: viaIpc(
      'file:open',
      "Error: ERR_FILE_NOT_FOUND (-6) loading 'file:///C:/Matters/Ashford/Exhibit%204.pdf'"
    ),
  },
  { kind: 'folder', error: nodeError('EISDIR', 'illegal operation on a directory, read') },
  { kind: 'busy', error: nodeError('EBUSY', `resource busy or locked, open '${EXHIBIT}'`) },
  { kind: 'noPermission', error: nodeError('EACCES', `permission denied, open '${EXHIBIT}'`) },
  { kind: 'noPermission', error: nodeError('EPERM', `operation not permitted, open '${EXHIBIT}'`) },
  { kind: 'noPermission', error: nodeError('EROFS', `read-only file system, open '${EXHIBIT}'`) },
  { kind: 'pathTooLong', error: nodeError('ENAMETOOLONG', `name too long, open '${EXHIBIT}'`) },
  { kind: 'networkGone', error: nodeError('ETIMEDOUT', `connection timed out, read`) },
  { kind: 'networkGone', error: nodeError('EIO', `i/o error, read`) },
  {
    kind: 'networkGone',
    error: viaIpc(
      'file:open',
      "Error: UNKNOWN: unknown error, open '\\\\fileserver\\matters\\Exhibit 4.pdf'"
    ),
  },
  { kind: 'diskFull', error: nodeError('ENOSPC', `no space left on device, write`) },
  {
    kind: 'tooLarge',
    error: Object.assign(new RangeError('File size (2306867200) is greater than 2 GiB'), {
      code: 'ERR_FS_FILE_TOO_LARGE',
    }),
  },
  {
    kind: 'tooManyPages',
    error: Object.assign(new Error('This file has 60,000 pages, more than the limit.'), {
      code: 'TOO_MANY_PAGES',
    }),
  },
  { kind: 'emptyFile', error: new Error('The file is empty (0 bytes) – nothing to open.') },
  {
    kind: 'notPdf',
    error: viaIpc(
      'file:open',
      'Error: Failed to parse PDF document (line:4 col:0 offset=66): No PDF header found'
    ),
  },
  {
    kind: 'locked',
    error: Object.assign(new Error('This PDF is locked with a password.'), {
      code: 'PASSWORD_PROTECTED',
    }),
  },
  {
    kind: 'damaged',
    error: viaIpc(
      'ops:merge',
      'Error: Failed to parse PDF document (line:20 col:166 offset=126): Failed to parse invalid PDF object'
    ),
  },
  { kind: 'damaged', error: new Error('Invalid PDF structure.') },
  {
    kind: 'damagedInside',
    error: viaIpc(
      'stamp:whiteout',
      'Error: Expected instance of PDFDict, but got instance of PDFInvalidObject'
    ),
  },
  {
    kind: 'damaged',
    error: Object.assign(new Error('The PDF is encrypted and could not be unlocked: x'), {
      code: 'DECRYPT_FAILED',
    }),
  },
];

describe('the plain-error table', () => {
  it.each(CASES)('reads a $kind failure as its row', ({ kind, error }) => {
    expect(plainFailure(error)?.kind).toBe(kind);
  });

  it('has a test case for every row', () => {
    const covered = new Set(CASES.map((item) => item.kind));
    expect(PLAIN_ERRORS.map((rule) => rule.kind).filter((kind) => !covered.has(kind))).toEqual([]);
  });

  it('names the file from the message when the caller does not', () => {
    expect(plainFailure(CASES[0]?.error)?.sentence).toBe(
      '“Exhibit 4.pdf” could not be found. It may have been moved, renamed or deleted, or its ' +
        'drive may be disconnected. Find it and open it again.'
    );
    expect(plainFailure(CASES[1]?.error)?.sentence).toMatch(/^“Exhibit 4\.pdf” could not be found/);
  });

  it('names the file the caller gives, over anything in the message', () => {
    const error = nodeError('EBUSY', 'resource busy or locked, open');
    expect(
      plainFailure(error, { filePath: '/home/a/Deposition of R. Ashford.pdf' })?.sentence
    ).toBe(
      '“Deposition of R. Ashford.pdf” is open in another program, such as Word, Acrobat or ' +
        'Outlook. Close it there, then try again.'
    );
  });

  it('says "that file" when no file is known', () => {
    expect(plainFailure(new Error('Invalid PDF structure.'))?.sentence).toBe(
      'That file is damaged and cannot be read. Ask the sender for a fresh copy.'
    );
  });

  it('gives a save its own remedy where the remedy differs', () => {
    const error = nodeError('EPERM', `operation not permitted, rename 'a.tmp' -> '${EXHIBIT}'`);
    expect(plainFailure(error, { action: 'save' })?.sentence).toBe(
      'Legion PDF cannot save “Exhibit 4.pdf” there. The file or its folder is read-only, or the ' +
        'file is open in another program. Use Save As to save it somewhere else, such as Documents.'
    );
  });

  it('calls a Windows path of 260 characters or more too long, whatever the code', () => {
    const deep = `C:\\Users\\counsel\\Documents\\Matters\\${'Ashford v Northwind\\'.repeat(12)}Exhibit 4.pdf`;
    expect(deep.length).toBeGreaterThanOrEqual(260);
    const error = nodeError('ENOENT', `no such file or directory, open '${deep}'`);
    expect(plainFailure(error)?.kind).toBe('pathTooLong');
    expect(
      plainFailure(nodeError('ENOENT', `no such file or directory, open '${EXHIBIT}'`))?.kind
    ).toBe('notFound');
  });

  it('leaves a missing PROGRAM alone: "spawn ENOENT" is not the attorney\'s file', () => {
    expect(
      plainFailure(Object.assign(new Error('spawn tesseract ENOENT'), { code: 'ENOENT' }))
    ).toBeNull();
  });

  it("leaves the app's own sentences and unrelated failures alone", () => {
    expect(
      plainFailure(new Error('Combining needs at least one file – nothing was selected.'))
    ).toBeNull();
    expect(plainFailure(viaIpc('ops:merge', 'Error: NotImplemented: ops:merge'))).toBeNull();
    expect(plainFailure(new Error('EXHIBIT A could not be stamped.'))).toBeNull();
  });

  it('reads a stray TypeError as a damaged file only while a PDF is being parsed', () => {
    const typeError = new TypeError("Cannot read properties of undefined (reading 'Pages')");
    expect(plainFailure(typeError)).toBeNull();
    expect(plainFailure(typeError, { parsing: true })?.kind).toBe('damaged');
  });

  it('sends an export to its own Change…, never to Save As', () => {
    const missing = plainSentence('notFound', { filePath: EXHIBIT, action: 'export' });
    expect(missing).toContain('Use Change… to choose another folder.');
    for (const { kind } of PLAIN_ERRORS) {
      expect(plainSentence(kind, { action: 'export' }), kind).not.toContain('Save As');
    }
  });

  it('never reads one of its own sentences as a new failure', () => {
    for (const rule of PLAIN_ERRORS) {
      for (const action of ['open', 'save', 'export'] as const) {
        const sentence = plainSentence(rule.kind, { filePath: EXHIBIT, action });
        expect(plainFailure(new Error(sentence)), sentence).toBeNull();
        expect(plainFailure(viaIpc('file:save', `Error: ${sentence}`)), sentence).toBeNull();
      }
    }
  });

  it('writes every sentence in house style: a full stop, no em dash, no codes', () => {
    for (const rule of PLAIN_ERRORS) {
      for (const action of ['open', 'save', 'export'] as const) {
        const sentence = plainSentence(rule.kind, { action });
        expect(sentence).toMatch(/\.$/);
        expect(sentence).not.toMatch(/\bE[A-Z]{2,}\b|ERR_|—/);
      }
    }
  });
});
