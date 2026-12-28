import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { ScrubMetadataOptions } from '@shared/types';
import { inspectHiddenInformation, revisionCount, scrubMetadata } from './scrub';
import { CLEAN_STRUCTURE, fileStructure, forensicHits } from './scrub-forensics.testkit';
import { markerInEarlierRevision, markerInOrphan, plainDocument } from './scrub-history.testkit';
import { ATTACHMENT_CARRIERS, COMMENT_CARRIERS, FORM_CARRIERS } from './scrub-plant-annots.testkit';
import { REMOVED_CARRIERS, type Carrier } from './scrub-plant.testkit';

const EVERYTHING: ScrubMetadataOptions = {
  clearInfoDict: true,
  clearXmp: true,
  removeAttachments: true,
  removeComments: true,
};

async function planted(carrier: Carrier, marker: string): Promise<Uint8Array> {
  return plainDocument(async (document) => {
    await carrier.plant(document, document.getPage(0), marker);
  });
}

/** Planted, proved present, scrubbed, proved absent — the whole claim in one place. */
async function expectRemoved(carrier: Carrier, options = EVERYTHING): Promise<Uint8Array> {
  const marker = `MARKER${carrier.name
    .replace(/[^A-Za-z]/g, '')
    .slice(0, 12)
    .toUpperCase()}Q7`;
  const source = await planted(carrier, marker);
  expect(forensicHits(source, marker), 'the marker was planted').toBeGreaterThan(0);

  const result = await scrubMetadata(source, options);

  expect(forensicHits(result.bytes, marker)).toBe(0);
  expect(await fileStructure(result.bytes)).toEqual(CLEAN_STRUCTURE);
  return result.bytes;
}

describe('Remove hidden information takes each carrier out of the saved bytes', () => {
  for (const carrier of [...REMOVED_CARRIERS, ...FORM_CARRIERS]) {
    it(`removes the ${carrier.name}`, async () => {
      await expectRemoved(carrier);
    });
  }

  for (const carrier of COMMENT_CARRIERS) {
    it(`removes the ${carrier.name} when comments are removed`, async () => {
      await expectRemoved(carrier);
    });
  }

  for (const carrier of ATTACHMENT_CARRIERS) {
    it(`removes the ${carrier.name} when attachments are removed`, async () => {
      await expectRemoved(carrier);
    });
  }

  it('drops an earlier saved revision of the file', async () => {
    const source = await markerInEarlierRevision('MARKERHISTORYQ7');
    expect(revisionCount(source)).toBe(2);
    expect(await fileStructure(source)).toMatchObject({ eofMarkers: 2, hasPrev: true });
    expect(forensicHits(source, 'MARKERHISTORYQ7')).toBeGreaterThan(0);

    const result = await scrubMetadata(source, EVERYTHING);

    expect(result.detail.revisionsBefore).toBe(2);
    expect(forensicHits(result.bytes, 'MARKERHISTORYQ7')).toBe(0);
    expect(await fileStructure(result.bytes)).toEqual(CLEAN_STRUCTURE);
  });

  it('drops an object nothing references', async () => {
    const source = await markerInOrphan('MARKERORPHANQ7');
    expect(forensicHits(source, 'MARKERORPHANQ7')).toBeGreaterThan(0);

    const result = await scrubMetadata(source, EVERYTHING);

    expect(result.detail.unreferencedRemoved).toBeGreaterThan(0);
    expect(forensicHits(result.bytes, 'MARKERORPHANQ7')).toBe(0);
  });

  it('gives the cleaned file a new identifier', async () => {
    const source = await plainDocument((document) => document.setAuthor('x'));
    const before = (await PDFDocument.load(source)).context.trailerInfo.ID?.toString();
    const result = await scrubMetadata(source, EVERYTHING);
    const after = (await PDFDocument.load(result.bytes)).context.trailerInfo.ID?.toString();
    expect(after).toBeDefined();
    expect(after).not.toEqual(before);
  });
});

describe('what Remove hidden information keeps, and says it keeps', () => {
  it('keeps comments and attachments unless asked, and counts them', async () => {
    const source = await planted(
      {
        name: 'both',
        plant: async (document, page, marker) => {
          await COMMENT_CARRIERS[0]?.plant(document, page, marker);
          await ATTACHMENT_CARRIERS[0]?.plant(document, page, marker);
        },
      },
      'MARKERKEEPQ7'
    );
    expect(await inspectHiddenInformation(source)).toMatchObject({ comments: 1, attachments: 1 });

    const result = await scrubMetadata(source, {
      ...EVERYTHING,
      removeAttachments: false,
      removeComments: false,
    });

    expect(result.detail.commentsFound).toBe(1);
    expect(result.detail.commentsRemoved).toBe(0);
    expect(result.detail.attachmentsRemoved).toBe(0);
    expect(forensicHits(result.bytes, 'MARKERKEEPQ7')).toBeGreaterThan(0);
  });

  it('reports the visible text, bookmarks and form values it leaves', async () => {
    const source = await plainDocument((document) => {
      const field = document.getForm().createTextField('name');
      field.setText('typed');
      field.addToPage(document.getPage(0), { x: 10, y: 10, width: 80, height: 20 });
    });
    const result = await scrubMetadata(source, EVERYTHING);
    expect(result.detail.reported.join(' ')).toMatch(
      /1 form field was kept with what is typed in it/
    );
    expect(result.detail.reported.at(-1)).toMatch(
      /The text and pictures a reader can see were not changed/
    );
  });

  it('says what it cleared, by name', async () => {
    const source = await plainDocument((document) => document.setAuthor('An Author'));
    const result = await scrubMetadata(source, EVERYTHING);
    expect(result.detail.clearedFields).toContain('Document properties (Author)');
  });

  it('is safe to run on a document with nothing hidden in it', async () => {
    const result = await scrubMetadata(await plainDocument(), EVERYTHING);
    expect(result.pagesOut).toBe(1);
    expect(result.detail.attachmentsFound).toBe(0);
    expect(await fileStructure(result.bytes)).toEqual(CLEAN_STRUCTURE);
  });
});
