/**
 * A combine or an insert that trips over one damaged file names THAT file,
 * not "Failed to parse PDF document (line:20 col:166 …)".
 */

import { describe, expect, it, vi } from 'vitest';
import { insertPagesFrom, mergeDocuments } from '@core/ops';
import { labelledPages, makeTestPdf } from '@core/ops/test-fixtures';
import { plainSentence } from '@shared/plain-error-text';
import { explainSourceFailure } from './source-diagnosis';

const DAMAGED_PATH = 'C:\\Matters\\Ashford\\Exhibit 7.pdf';

async function damaged(): Promise<Uint8Array> {
  return (await makeTestPdf({ pages: labelledPages(3) })).slice(0, 300);
}

async function failureOf(work: Promise<unknown>): Promise<unknown> {
  return work.then(
    () => {
      throw new Error('The operation was expected to fail.');
    },
    (error: unknown) => error
  );
}

describe('explainSourceFailure', () => {
  it('names the damaged file in a combine', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const good = {
      filePath: 'C:\\Matters\\Ashford\\Exhibit 6.pdf',
      bytes: await makeTestPdf({ pages: labelledPages(2) }),
    };
    const bad = { filePath: DAMAGED_PATH, bytes: await damaged() };
    const sources = [good, bad].map((source) => ({ name: source.filePath, bytes: source.bytes }));
    const error = await failureOf(
      mergeDocuments(sources, { preserveBookmarks: true, bookmarkEachFile: true })
    );

    const explained = await explainSourceFailure(error, [good, bad]);

    expect((explained as Error).message).toBe(
      plainSentence('damaged', { filePath: DAMAGED_PATH, action: 'open' })
    );
  });

  it('names the damaged file pages were being inserted from', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const sourceBytes = await damaged();
    const target = await makeTestPdf({ pages: labelledPages(2) });
    const error = await failureOf(insertPagesFrom(target, { atPage: 1, sourceBytes }));

    const explained = await explainSourceFailure(error, [
      { filePath: DAMAGED_PATH, bytes: sourceBytes },
    ]);

    expect((explained as Error).message).toMatch(/^“Exhibit 7\.pdf” is damaged/);
  });

  it('leaves a failure that is not about reading a file exactly as it was', async () => {
    const own = new RangeError('Combining needs at least one file – nothing was selected.');
    expect(
      await explainSourceFailure(own, [{ filePath: DAMAGED_PATH, bytes: await damaged() }])
    ).toBe(own);
  });

  it('leaves a parse failure alone when every file on disk reads', async () => {
    const parse = new Error('Failed to parse PDF document (line:1 col:0 offset=0): odd');
    const good = { filePath: DAMAGED_PATH, bytes: await makeTestPdf({ pages: labelledPages(1) }) };
    expect(await explainSourceFailure(parse, [good])).toBe(parse);
  });
});
