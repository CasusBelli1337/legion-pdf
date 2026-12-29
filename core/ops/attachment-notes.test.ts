import { expect, it } from 'vitest';
import { deletePages } from './delete-pages';
import { extractPages } from './extract';
import { insertPagesFrom } from './insert';
import { mergeDocuments } from './merge';
import { forensicHits } from './scrub-forensics.testkit';
import { splitByRanges } from './split';
import { labelledPages, makeTestPdf } from './test-fixtures';

const name = 'Exhibit A.pdf';
const note = 'The 2 files attached to Exhibit A.pdf were not carried over.';
const marker = 'EXHIBITATTACHMENTWORDS';
const hostMarker = 'HOSTATTACHMENTWORDS';

function exhibit() {
  return makeTestPdf({
    pages: labelledPages(3),
    attachments: [
      { name: 'One.txt', content: marker },
      { name: 'Two.txt', content: marker },
    ],
  });
}

it('Delete reports the attachments in the original file', async () => {
  const source = await exhibit();
  expect(forensicHits(source, marker)).toBeGreaterThan(0);
  const result = await deletePages(source, { pages: [1] }, undefined, name);
  expect(forensicHits(result.bytes, marker)).toBe(0);
  expect(result.detail.notes).toEqual([note]);
});

it('Split and moving pages each give one warning per input, independent of part count', async () => {
  const source = await exhibit();
  const split = await splitByRanges(source, ['1', '2-3'], undefined, name);
  const moved = await extractPages(source, { pages: [1], removeFromSource: true }, undefined, name);
  for (const bytes of [...split.detail.parts, moved.bytes, moved.detail.sourceBytes]) {
    expect(forensicHits(bytes, marker)).toBe(0);
  }
  expect(split.detail.notes).toEqual([note]);
  expect(moved.detail.notes).toEqual([note]);
});

it('Insert warns only for the inserted file and preserves the host attachment', async () => {
  const host = await makeTestPdf({
    pages: labelledPages(1),
    attachments: [{ name: 'Host.txt', content: hostMarker }],
  });
  const result = await insertPagesFrom(host, {
    atPage: 1,
    sourceBytes: await exhibit(),
    sourceName: name,
  });
  expect(forensicHits(result.bytes, marker)).toBe(0);
  expect(forensicHits(result.bytes, hostMarker)).toBeGreaterThan(0);
  expect(result.detail.notes).toEqual([note]);
});

it('Combine names each affected source and handles singular and plural counts', async () => {
  const bytes = await makeTestPdf({
    pages: labelledPages(1),
    attachments: [{ name: 'Host.txt', content: hostMarker }],
  });
  const combined = await mergeDocuments(
    [
      { name, bytes: await exhibit() },
      { name: 'B.pdf', bytes },
    ],
    { preserveBookmarks: false }
  );
  expect(forensicHits(combined.bytes, marker)).toBe(0);
  expect(forensicHits(combined.bytes, hostMarker)).toBe(0);
  expect(combined.detail.notes).toEqual([
    note,
    'The 1 file attached to B.pdf was not carried over.',
  ]);
});
