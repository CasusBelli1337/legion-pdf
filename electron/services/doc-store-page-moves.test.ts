/**
 * The store announces every change that renumbers a document's pages
 * (`#seam:page-moves`), including the same change run backwards by Undo, so a
 * redaction mark is never left on a page number that now names another page.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PageNews } from '@shared/types';
import { insertedPagesMap, removedPagesMap, reorderedPagesMap } from '@core/ops';
import { DocStore } from './doc-store';

async function makePdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage([612, 792]);
  return doc.save();
}

describe('DocStore page moves', () => {
  let workDir: string;
  let store: DocStore;
  let moves: PageNews[];
  let docId: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'doc-store-moves-'));
    moves = [];
    store = new DocStore({
      recentFilePath: join(workDir, 'recent.json'),
      onPagesMoved: (_docId, move) => moves.push(move),
    });
    const filePath = join(workDir, 'brief.pdf');
    await writeFile(filePath, await makePdf(4));
    docId = (await store.openFile(filePath)).id;
  });
  afterEach(() => rm(workDir, { recursive: true, force: true }));

  it('names the pages a change rewrote, or all of them when it does not say', async () => {
    await store.setBytes(docId, await makePdf(4), undefined, undefined, undefined, [3]);
    await store.undo(docId);
    await store.setBytes(docId, await makePdf(4), undefined, undefined, undefined, []);
    await store.setBytes(docId, await makePdf(4));
    expect(moves).toEqual([{ changed: [3] }, { changed: [3] }, { changed: 'all' }]);
  });

  it('takes back what both changes did when one Undo step holds two', async () => {
    await store.setBytes(docId, await makePdf(4), 'edit', undefined, undefined, [2]);
    const { undoMark } = store.undoState(docId);
    await store.setBytes(docId, await makePdf(4), 'copies', undoMark, undefined, [4]);
    moves.length = 0;
    await store.undo(docId);
    expect(moves).toEqual([{ changed: [2, 4] }]);
  });

  it('announces a delete, then the same move backwards on Undo and again on Redo', async () => {
    await store.setBytes(docId, await makePdf(3), undefined, undefined, removedPagesMap(4, [1]));
    await store.undo(docId);
    await store.redo(docId);
    expect(moves).toEqual([{ map: [null, 1, 2, 3] }, { map: [2, 3, 4] }, { map: [null, 1, 2, 3] }]);
  });

  it('announces an insert and a reorder', async () => {
    await store.setBytes(docId, await makePdf(5), undefined, undefined, insertedPagesMap(4, 2, 1));
    await store.setBytes(
      docId,
      await makePdf(5),
      undefined,
      undefined,
      reorderedPagesMap([2, 1, 3, 4, 5])
    );
    expect(moves).toEqual([{ map: [1, 3, 4, 5] }, { map: [2, 1, 3, 4, 5] }]);
  });

  // The drift guard: a future page operation that forgets its map.
  it('calls a page count that changed without a map unknown, forwards and on Undo', async () => {
    await store.setBytes(docId, await makePdf(2));
    await store.undo(docId);
    expect(moves).toEqual([{ unknown: true }, { unknown: true }]);
  });
});
