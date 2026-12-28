/// <reference types="node" />
/**
 * The panel's "what Centurion can read" line against the request itself
 * (Lane 17: the red team had read the code but never captured a request).
 *
 * A PDF with something planted for every row of `CENTURION_READS` goes through
 * the real builder – pdf.js reads the pages, the hidden lines are boxed the way
 * main's unseen-text rule reports them, a pending mark covers one line, and
 * `buildAskPayload` assembles the request – and each row's rule is held against
 * that request. The line is written from the same table. The whole chain,
 * through the built app to a captured HTTP request, is Lane 17's qa-centurion.
 */

import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFName, PDFOperator, PDFString, StandardFonts, rgb } from 'pdf-lib';
import {
  CENTURION_READS,
  HIDDEN_OPEN,
  WITHHELD,
  centurionReadsLine,
} from '@shared/centurion-reads';
import type { ReadKind } from '@shared/centurion-reads';
import { openBytes } from '@renderer/lib/layout/node-pipeline.testkit';
import { buildAskPayload } from './ask-payload';

vi.mock('@renderer/lib/pdfjs', () => ({
  loadDocument: (bytes: Uint8Array) => openBytes(bytes),
}));

/** Something planted in the fixture for every row; a new row does not compile without one. */
const PLANTED: Record<ReadKind, string> = {
  pageText: 'ZQXVISIBLE',
  hiddenText: 'ZQXWHITE',
  pendingMarks: 'ZQXMARKED',
  comments: 'ZQXCOMMENT',
  formAnswers: 'ZQXFORMANSWER',
  bookmarks: 'ZQXBOOKMARK',
  properties: 'ZQXAUTHOR',
};
const LAYER_TEXT = 'ZQXLAYEROFF';
const OUTSIDE_CROP = 'ZQXOUTSIDECROP';
const MARKED_LINE = { x: 70, y: 606, width: 420, height: 16 };

async function plantedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.setAuthor(PLANTED.properties);
  doc.setTitle(`${PLANTED.properties} title`);
  const layer = doc.context.register(
    doc.context.obj({ Type: 'OCG', Name: PDFString.of('Draft notes') })
  );
  doc.catalog.set(
    PDFName.of('OCProperties'),
    doc.context.obj({ OCGs: [layer], D: { OFF: [layer], Order: [layer] } })
  );
  const page = doc.addPage([612, 792]);
  page.setCropBox(0, 0, 612, 730);
  const line = (text: string, y: number, white = false): void =>
    page.drawText(text, { x: 72, y, size: 12, font, ...(white ? { color: rgb(1, 1, 1) } : {}) });
  line(`Declaration of Daniel R. Ashford ${PLANTED.pageText}`, 670);
  line(`The settlement figure was ${PLANTED.pendingMarks} dollars.`, 610);
  line(`${PLANTED.hiddenText} privileged note to file`, 580, true);
  page.node.Resources()?.set(PDFName.of('Properties'), doc.context.obj({ MC0: layer }));
  page.pushOperators(PDFOperator.of('BDC' as never, [PDFName.of('OC'), PDFName.of('MC0')]));
  line(`${LAYER_TEXT} draft remark`, 550);
  page.pushOperators(PDFOperator.of('EMC' as never));
  line(`${OUTSIDE_CROP} trimmed header`, 760);
  line('Executed at Sacramento, California.', 520);
  const field = doc.getForm().createTextField('client.reference');
  field.setText(PLANTED.formAnswers);
  field.addToPage(page, { x: 72, y: 440, width: 260, height: 22 });
  page.node.addAnnot(
    doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [400, 600, 420, 620],
        Contents: PDFString.of(`${PLANTED.comments} ask the client`),
      })
    )
  );
  const outlines = doc.context.nextRef();
  const item = doc.context.register(
    doc.context.obj({
      Title: PDFString.of(PLANTED.bookmarks),
      Parent: outlines,
      Dest: [page.ref, 'Fit'],
    })
  );
  doc.context.assign(
    outlines,
    doc.context.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 })
  );
  doc.catalog.set(PDFName.of('Outlines'), outlines);
  return doc.save();
}

/** Where the white line and the switched-off layer's line sit: what main's `ops:unseenText` answers. */
const UNSEEN = [
  { x: 70, y: 576, width: 420, height: 16 },
  { x: 70, y: 546, width: 420, height: 16 },
];

/**
 * The request the panel hands the main process, as JSON. `documentText` is the
 * only part of it made from the document; main wraps it in <document> tags and
 * adds nothing (electron/services/anthropic.test.ts holds that half).
 */
async function requestFor(bytes: Uint8Array): Promise<string> {
  const { extractDocumentText } = await import('@renderer/lib/extract-text');
  const extracted = await extractDocumentText(bytes, undefined, {
    withheld: new Map([[1, [MARKED_LINE]]]),
    unseen: new Map([[1, UNSEEN]]),
  });
  const selection = { mode: 'whole' as const, from: 1, to: 1, currentPage: 1, pageCount: 1 };
  const question = [{ role: 'user' as const, content: 'What is this document?' }];
  return JSON.stringify(buildAskPayload('doc-1', question, selection, extracted.text, true));
}

describe('what Centurion is sent, row by row of the table the panel line is written from', () => {
  it('the request carries each kind of content exactly as its row says', async () => {
    const wire = await requestFor(await plantedPdf());
    for (const kind of Object.keys(CENTURION_READS) as ReadKind[]) {
      const marker = PLANTED[kind];
      const rule = CENTURION_READS[kind].rule;
      const labelled = new RegExp(`\\${HIDDEN_OPEN}[^\\]]*${marker}`).test(wire);
      if (rule === 'sent') expect(wire.includes(marker) && !labelled, kind).toBe(true);
      if (rule === 'labelled') expect(labelled, kind).toBe(true);
      if (rule === 'left-out')
        expect(!wire.includes(marker) && wire.includes(WITHHELD), kind).toBe(true);
      if (rule === 'never') expect(wire.includes(marker), kind).toBe(false);
    }
  });

  it('text on a switched-off layer is labelled, and text outside the page is labelled or absent', async () => {
    const wire = await requestFor(await plantedPdf());
    for (const marker of [LAYER_TEXT, OUTSIDE_CROP]) {
      const labelled = new RegExp(`\\${HIDDEN_OPEN}[^\\]]*${marker}`).test(wire);
      expect(!wire.includes(marker) || labelled, marker).toBe(true);
    }
    expect(new RegExp(`\\${HIDDEN_OPEN}[^\\]]*${LAYER_TEXT}`).test(wire)).toBe(true);
  });

  it('the panel line names every row, in plain English', () => {
    const line = centurionReadsLine('Anthropic');
    for (const entry of Object.values(CENTURION_READS))
      expect(line).toContain(entry.words.slice(1));
    expect(line).toBe(
      'What goes to Anthropic when you ask: the text of the pages you chose. ' +
        'Text nobody can see on the page goes too, marked as hidden. ' +
        'Text under redaction marks you have not applied is left out. ' +
        'Never sent: comments, form answers, bookmarks and document properties.'
    );
  });
});
