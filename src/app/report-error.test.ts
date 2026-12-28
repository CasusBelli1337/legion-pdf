/**
 * The footer's error line: a plain-error table sentence names its own file and
 * stands alone; only a failure in the app's own words gets the action's prefix.
 * The reviewers' "Could not open that file: “x” could not be found" said the
 * file twice.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { reportError } from './report-error';
import { useAppStore } from './store';

function viaIpc(channel: string, inner: string): Error {
  return new Error(`Error invoking remote method '${channel}': ${inner}`);
}

const NOT_FOUND =
  '“Engagement letter.html” could not be found. It may have been moved, renamed or deleted, ' +
  'or its drive may be disconnected. Find it and open it again.';

describe('reportError', () => {
  beforeEach(() => useAppStore.getState().setError(null, null));

  it('shows a raw Chromium load error as the table sentence, with no prefix', () => {
    const raw = viaIpc(
      'file:open',
      "Error: ERR_FILE_NOT_FOUND (-6) loading 'file:///home/ashford/Letters/Engagement%20letter.html'"
    );
    reportError('Could not open that file:', raw, null);
    expect(useAppStore.getState().error).toBe(NOT_FOUND);
  });

  it('shows a sentence the main process already worded from the table, with no prefix', () => {
    reportError('Could not open that file:', viaIpc('file:open', `Error: ${NOT_FOUND}`), null);
    expect(useAppStore.getState().error).toBe(NOT_FOUND);
  });

  it('prefixes a failure the table does not know, without the plumbing', () => {
    reportError(
      'Could not print:',
      viaIpc('file:print', 'RangeError: Page 9 is outside this 3-page document.'),
      null
    );
    expect(useAppStore.getState().error).toBe(
      'Could not print: Page 9 is outside this 3-page document.'
    );
  });
});
