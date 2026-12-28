/**
 * The pages too large to draw travel with the bytes they belong to: every
 * version the doc store holds is surveyed by the same load that counts its
 * pages, so the viewer is never told about one version while drawing another.
 * The size limit is lowered to 64 KB for this file only.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type * as SizeLimits from '@shared/size-limits';
import { pageUnpackingTo } from '@core/streams/streams.testkit';
import { DocStore } from './doc-store';

vi.mock('@shared/size-limits', async (importOriginal) => ({
  ...(await importOriginal<typeof SizeLimits>()),
  MAX_UNPACKED_STREAM_BYTES: 64 * 1024,
}));

let workDir = '';

async function ordinary(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.addPage([612, 792]);
  return document.save();
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'legion-pdf-draw-limit-'));
});

afterAll(async () => {
  if (workDir !== '') await rm(workDir, { recursive: true, force: true });
});

describe('the doc store and pages too large to draw', () => {
  it('names them in the session, and forgets them with the version they belonged to', async () => {
    const store = new DocStore({ recentFilePath: join(workDir, 'recent.json') });
    const hostile = await store.adopt(await pageUnpackingTo(256 * 1024), 'hostile.pdf');
    expect(hostile.pageCount).toBe(1);
    expect(hostile.pagesTooLargeToDraw).toEqual([1]);

    const edited = await store.setBytes(hostile.id, await ordinary());
    expect(edited.pagesTooLargeToDraw).toEqual([]);

    await store.undo(hostile.id);
    expect(store.session(hostile.id).pagesTooLargeToDraw).toEqual([1]);
  });

  it('names none for a page just under the limit', async () => {
    const store = new DocStore({ recentFilePath: join(workDir, 'recent.json') });
    const session = await store.adopt(await pageUnpackingTo(60 * 1024), 'fine.pdf');
    expect(session.pagesTooLargeToDraw).toEqual([]);
  });
});
