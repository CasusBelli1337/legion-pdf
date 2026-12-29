/**
 * The rule every write in this app keeps: the saved file is ONE revision and
 * holds only objects something still uses. Checked on the paths where a lapse
 * would hand back what the attorney removed — a deleted comment, the words a
 * text edit replaced, a redacted page, a flattened note — each starting from a
 * file that arrived with an edit history and an orphaned object.
 */

import { applyWithFixture as applyRedactions } from '@core/redact/raster.testkit';
import { nodeRenderPort } from '@core/ops/scrub-render.testkit';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { addComment, removeComment } from '@core/comments';
import { inspectTextAt, replaceText } from '@core/edit';
import { makeTextPdf } from '@core/edit/edit-testkit';
import { fakePageRaster } from '@core/redact/raster.testkit';
import { deletePages } from './delete-pages';
import { flattenAnnotations } from './flatten';
import { scrubMetadata } from './scrub';
import { CLEAN_STRUCTURE, fileStructure, forensicHits } from './scrub-forensics.testkit';
import { withHistory } from './scrub-history.testkit';

const PAST = 'MARKERHISTORYQ9';
const NOTE = 'MARKERNOTETEXTQ9';

async function prose(): Promise<Uint8Array> {
  const bytes = await makeTextPdf({
    width: 400,
    height: 400,
    lines: [
      { text: 'The parties agree that the closing date is', x: 60, y: 300 },
      { text: 'March 3, 2026 unless extended.', x: 60, y: 286 },
    ],
  });
  return withHistory(bytes, PAST);
}

async function expectClean(bytes: Uint8Array, ...markers: string[]): Promise<void> {
  expect(await fileStructure(bytes)).toEqual(CLEAN_STRUCTURE);
  for (const marker of [PAST, ...markers]) expect(forensicHits(bytes, marker)).toBe(0);
}

describe('every save writes one revision and nothing unused', () => {
  it('the starting file really has a past', async () => {
    const source = await prose();
    expect(await fileStructure(source)).toMatchObject({ eofMarkers: 2, hasPrev: true });
    expect((await fileStructure(source)).unreachable).toBeGreaterThan(0);
    expect(forensicHits(source, PAST)).toBeGreaterThan(0);
  });

  it('deleting a comment leaves no trace of it', async () => {
    const added = await addComment(await prose(), {
      page: 1,
      at: { x: 20, y: 380 },
      text: NOTE,
      author: 'Reviewer',
    });
    const removed = await removeComment(added.bytes, { id: added.detail.id });
    await expectClean(removed.bytes, NOTE);
  });

  it('a text edit does not keep the words it replaced', async () => {
    const source = await prose();
    const document = await PDFDocument.load(source, { updateMetadata: false });
    const block = await inspectTextAt(document, { page: 1, at: { x: 100, y: 290 } });
    if (block === null) throw new Error('fixture paragraph not found');
    const edited = await replaceText(source, { page: 1, block, text: 'Rewritten paragraph.' });
    await expectClean(edited.bytes);
    expect(forensicHits(edited.bytes, 'closing date')).toBe(0);
  });

  it('deleting a page does not keep it', async () => {
    const source = await withHistory(await prose(), 'unused');
    const twoPages = await PDFDocument.load(source, { updateMetadata: false });
    const [copy] = await twoPages.copyPages(twoPages, [0]);
    if (copy === undefined) throw new Error('fixture copy failed');
    twoPages.addPage(copy).drawText('MARKERPAGETWOQ9', { x: 20, y: 20 });
    const result = await deletePages(await twoPages.save(), { pages: [2] });
    await expectClean(result.bytes, 'MARKERPAGETWOQ9');
  });

  it('flattening writes one clean revision', async () => {
    const added = await addComment(await prose(), {
      page: 1,
      at: { x: 20, y: 380 },
      text: NOTE,
      author: 'Reviewer',
    });
    const result = await flattenAnnotations(added.bytes, {});
    await expectClean(result.bytes);
  });

  it('Remove hidden information writes one clean revision', async () => {
    const result = await scrubMetadata(await prose(), {
      clearInfoDict: true,
      clearXmp: true,
      removeAttachments: true,
      removeComments: true,
    });
    await expectClean(result.bytes);
  });

  it('a redaction writes one clean revision', async () => {
    const source = await prose();
    const outcome = await applyRedactions(
      source,
      {
        boxes: [{ id: 'm', page: 1, rect: { x: 50, y: 280, width: 300, height: 40 } }],
        dpi: 72,
        reOcr: false,
        verifyStrings: ['closing date'],
      },
      {
        render: nodeRenderPort,
        rasterize: () =>
          Promise.resolve(
            fakePageRaster({ crop: { x: 0, y: 0, width: 400, height: 400 }, dpi: 72 })
          ),
      }
    );
    await expectClean(outcome.result.bytes);
    expect(forensicHits(outcome.result.bytes, 'closing date')).toBe(0);
  });
});
