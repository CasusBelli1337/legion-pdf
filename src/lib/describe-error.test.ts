/**
 * The renderer's one net under every failure: a file failure still in Node's
 * or Chromium's words is read against the plain-error table; anything else
 * loses only the IPC plumbing. A prefix is for the app's own wording only.
 */

import { describe, expect, it } from 'vitest';
import { describeError, describeFailure } from './describe-error';

function viaIpc(channel: string, inner: string): Error {
  return new Error(`Error invoking remote method '${channel}': ${inner}`);
}

const NOT_FOUND =
  '“Exhibit 4.pdf” could not be found. It may have been moved, renamed or deleted, or its ' +
  'drive may be disconnected. Find it and open it again.';

describe('describeError', () => {
  it('turns a raw Node error into the plain-error table sentence', () => {
    const raw = viaIpc(
      'ops:merge',
      "Error: ENOENT: no such file or directory, open 'C:\\Matters\\Ashford\\Exhibit 4.pdf'"
    );
    expect(describeError(raw)).toBe(NOT_FOUND);
  });

  it('strips the wrapper and any leading "SomeError:" from the app\'s own sentence', () => {
    expect(describeError(viaIpc('file:undo', 'Error: The file is damaged.'))).toBe(
      'The file is damaged.'
    );
    expect(
      describeError(viaIpc('ops:merge', 'RangeError: Page 9 is outside this 3-page document.'))
    ).toBe('Page 9 is outside this 3-page document.');
  });

  it('leaves a plain sentence alone and trims it', () => {
    expect(describeError(new Error('  Tesseract is not installed. '))).toBe(
      'Tesseract is not installed.'
    );
  });

  it('copes with something that is not an Error at all', () => {
    expect(describeError('just a string')).toBe('just a string');
  });

  it('comes back empty for an empty message, so a caller can supply its own sentence', () => {
    expect(describeError(new Error('   '))).toBe('');
  });
});

describe('describeFailure', () => {
  it('lets a plain-error table sentence stand alone: the file is named once', () => {
    const raw = viaIpc(
      'file:open',
      "Error: ENOENT: no such file or directory, open '/a/Exhibit 4.pdf'"
    );
    expect(describeFailure('Could not open that file:', raw)).toBe(NOT_FOUND);
  });

  it('recognizes a table sentence the main process already worded', () => {
    expect(
      describeFailure('Could not open that file:', viaIpc('file:open', `Error: ${NOT_FOUND}`))
    ).toBe(NOT_FOUND);
  });

  it('recognizes a save sentence and the "That file" wording too', () => {
    const save =
      'There is not enough space on the drive to save that file. Free some space, or use Save As ' +
      'to save it on another drive.';
    expect(describeFailure('Could not save:', new Error(save))).toBe(save);
  });

  it("puts the prefix in front of a failure in the app's own words", () => {
    expect(
      describeFailure('Could not save:', viaIpc('file:save', 'Error: The disk said no.'))
    ).toBe('Could not save: The disk said no.');
  });
});
