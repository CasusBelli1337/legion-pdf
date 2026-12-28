import { PDFDocument, PDFHexString } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { plainDocument } from '@core/ops/scrub-history.testkit';
import {
  ATTACHMENT_CARRIERS,
  COMMENT_CARRIERS,
  FORM_CARRIERS,
} from '@core/ops/scrub-plant-annots.testkit';
import { QUOTE_KEY } from '@core/comments';
import { REMOVED_CARRIERS, annotate, type Carrier } from '@core/ops/scrub-plant.testkit';
import { findTermCarriers } from './carriers';
import { REPORTED_CARRIERS } from './carriers-plant.testkit';

/** Spaced like a name, so a match has to survive whitespace and case. */
const TERM = 'Daniel R. Ashford';

async function census(carrier: Carrier, term = TERM) {
  const bytes = await plainDocument(async (document) => {
    await carrier.plant(document, document.getPage(0), term);
  });
  return findTermCarriers(await PDFDocument.load(bytes), [term]);
}

const NOT_TEXT = new Set(['page thumbnail', 'JPEG EXIF', 'JPEG comment']);

const EXPECTED_KIND: Record<string, string> = {
  'document properties (Info)': 'document-info',
  'custom Info field': 'document-info',
  'document XMP': 'xmp-metadata',
  'page XMP': 'xmp-metadata',
  'picture XMP': 'xmp-metadata',
  'document JavaScript': 'javascript',
  'open action': 'javascript',
  'link that runs a script': 'link',
  'link that launches a file': 'link',
  'attached file (name and contents)': 'attachment',
  'file pinned to a page': 'attachment',
};

function expectedKind(name: string, fallback: string): string {
  return EXPECTED_KIND[name] ?? fallback;
}

describe('the carrier census finds a term wherever a PDF can keep it', () => {
  const removable = [...REMOVED_CARRIERS, ...FORM_CARRIERS].filter(
    (carrier) => !NOT_TEXT.has(carrier.name)
  );
  for (const carrier of removable) {
    it(`finds it in the ${carrier.name}`, async () => {
      const hits = await census(carrier);
      const fallback = FORM_CARRIERS.includes(carrier) ? 'form-field' : 'other';
      expect(hits.map((hit) => hit.kind)).toContain(expectedKind(carrier.name, fallback));
    });
  }

  for (const carrier of [...COMMENT_CARRIERS, ...ATTACHMENT_CARRIERS]) {
    it(`finds it in the ${carrier.name}`, async () => {
      const hits = await census(carrier);
      const kinds = hits.map((hit) => hit.kind);
      expect(kinds).toContain(expectedKind(carrier.name, 'comment'));
      expect(hits.find((hit) => hit.kind !== 'other')?.where).toMatch(/page 1|attached file/);
    });
  }

  for (const { carrier, kind } of REPORTED_CARRIERS) {
    it(`finds it in the ${carrier.name}`, async () => {
      expect((await census(carrier)).map((hit) => hit.kind)).toContain(kind);
    });
  }

  it('finds a note on page 9 that quotes a name drawn on page 2', async () => {
    const bytes = await plainDocument(async (document) => {
      for (let page = 2; page <= 10; page += 1) document.addPage([300, 300]);
      await COMMENT_CARRIERS[0]?.plant(document, document.getPage(8), TERM);
    });
    const hits = findTermCarriers(await PDFDocument.load(bytes), [TERM]);
    expect(hits).toContainEqual(
      expect.objectContaining({ kind: 'comment', page: 9, where: 'comment on page 9' })
    );
  });

  it('finds it in the words a comment quotes from a text selection', async () => {
    const hits = await census({
      name: 'quoted selection',
      plant: (document, page, marker) =>
        void annotate(document, page, {
          Subtype: 'Highlight',
          QuadPoints: [10, 40, 40, 40, 10, 10, 40, 10],
          [QUOTE_KEY]: PDFHexString.fromText(marker),
        }),
    });
    expect(hits).toContainEqual(expect.objectContaining({ kind: 'comment', page: 1 }));
  });

  it('does not report a term that is only on the page itself', async () => {
    const bytes = await plainDocument();
    const hits = findTermCarriers(await PDFDocument.load(bytes), ['Ordinary page text']);
    expect(hits).toEqual([]);
  });

  it('does not mistake a different name for the term', async () => {
    const hits = await census(COMMENT_CARRIERS[0] as Carrier, 'Daniel R. Ashby');
    expect(findTermCarriers(await PDFDocument.load(await plainDocument()), [TERM])).toEqual([]);
    expect(hits.every((hit) => hit.term === 'Daniel R. Ashby')).toBe(true);
  });
});
