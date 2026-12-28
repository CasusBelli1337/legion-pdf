/**
 * Recoveries an adversarial review made from files this app had saved, kept
 * closed. Each plants a fictional marker, runs the one operation, and searches
 * the raw output the way a forensic examiner would.
 */

import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFString, StandardFonts, rgb } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { addComment, removeComment } from '@core/comments';
import { fillFormFields } from './fill-form';
import { flattenAnnotations } from './flatten';
import { insertPagesFrom } from './insert';
import { mergeDocuments } from './merge';
import { finish, loadPdf } from './pdf-io';
import { scrubMetadata } from './scrub';
import { CLEAN_STRUCTURE, fileStructure, forensicHits } from './scrub-forensics.testkit';
import { appendRevision, plainDocument } from './scrub-history.testkit';
import { annotate } from './scrub-plant.testkit';
import { layeredPdf } from './scrub-layers-fixtures.testkit';

const EVERYTHING = { clearInfoDict: true, clearXmp: true, removeAttachments: true };

/** Two pages; page 1 links to page 2, which carries the marker. */
async function linkedPair(marker: string): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  const first = document.addPage([300, 300]);
  first.drawText('Contents', { x: 20, y: 250, size: 12, font });
  const second = document.addPage([300, 300]);
  second.drawText(marker, { x: 20, y: 200, size: 12, font });
  annotate(document, first, { Subtype: 'Link', Dest: [second.ref, PDFName.of('Fit')] });
  return document.save();
}

describe('closed recoveries', () => {
  it('inserting one page of another file does not bring its linked page along', async () => {
    const source = await linkedPair('MARKERLINKEDPAGEQ5');
    const result = await insertPagesFrom(await plainDocument(), {
      atPage: 1,
      sourceBytes: source,
      sourcePages: [1],
    });
    expect(forensicHits(result.bytes, 'MARKERLINKEDPAGEQ5')).toBe(0);
    expect(await fileStructure(result.bytes)).toEqual(CLEAN_STRUCTURE);
  });

  it('combining files keeps their internal links working, with no stray page copies', async () => {
    const result = await mergeDocuments(
      [
        { name: 'one.pdf', bytes: await linkedPair('MARKERCOMBINEONEQ5') },
        { name: 'two.pdf', bytes: await linkedPair('MARKERCOMBINETWOQ5') },
      ],
      { preserveBookmarks: true }
    );
    expect(result.pagesOut).toBe(4);
    expect(await fileStructure(result.bytes)).toEqual(CLEAN_STRUCTURE);
    const merged = await PDFDocument.load(result.bytes);
    const link = merged.getPage(2).node.Annots()?.lookup(0)?.toString() ?? '';
    expect(link).toContain(merged.getPage(3).ref.toString());
  });

  it('a file that arrives with a hidden page copy behind a link saves without it', async () => {
    const document = await PDFDocument.load(await linkedPair('MARKERSTRAYCOPYQ5'));
    const target = document.getPage(1);
    const copy = document.context.register(target.node.clone());
    const link = document.getPage(0).node.Annots()?.lookupMaybe(0, PDFDict);
    link?.set(PDFName.of('Dest'), document.context.obj([copy, PDFName.of('Fit')]));
    const withStray = await document.save();
    const saved = await finish(await loadPdf(withStray), 2, 2, null, 'document');
    expect(await fileStructure(saved.bytes)).toEqual(CLEAN_STRUCTURE);
  });

  async function withTemplate(): Promise<Uint8Array> {
    const document = await PDFDocument.load(await plainDocument());
    const font = await document.embedFont(StandardFonts.Helvetica);
    const template = document.addPage([200, 200]);
    template.drawText('MARKERTEMPLATEQ5', { x: 10, y: 100, size: 12, font });
    document.removePage(1);
    document.catalog.set(
      PDFName.of('Names'),
      document.context.obj({ Templates: { Names: [PDFString.of('stamp'), template.ref] } })
    );
    return document.save();
  }

  it('an ordinary save keeps a hidden page template; Remove hidden information removes it', async () => {
    const saved = await finish(await loadPdf(await withTemplate()), 1, 1, null, 'document');
    expect(forensicHits(saved.bytes, 'MARKERTEMPLATEQ5')).toBeGreaterThan(0);
    const scrubbed = await scrubMetadata(saved.bytes, EVERYTHING);
    expect(forensicHits(scrubbed.bytes, 'MARKERTEMPLATEQ5')).toBe(0);
    expect(scrubbed.detail.clearedFields).toContain('Hidden page templates (1)');
  });

  it('one run removes a hidden layer AND text nobody can see on the same page', async () => {
    const source = await layeredPdf({
      layers: [{ name: 'MARKERLAYERNAMEQ5', off: true }],
      content: [
        'BT /F1 12 Tf 20 250 Td (Visible words) Tj ET',
        '/OC /L0 BDC BT /F1 12 Tf 20 200 Td (MARKERONLAYERQ5) Tj ET EMC',
        'BT 1 1 1 rg /F1 12 Tf 20 150 Td (MARKERWHITEINKQ5) Tj ET',
      ].join('\n'),
    });
    const result = await scrubMetadata(source, EVERYTHING);
    for (const marker of ['MARKERLAYERNAMEQ5', 'MARKERONLAYERQ5', 'MARKERWHITEINKQ5']) {
      expect(forensicHits(result.bytes, marker), marker).toBe(0);
    }
    expect(forensicHits(result.bytes, 'Visible words')).toBeGreaterThan(0);
    expect(result.detail.couldNotCheck).toEqual([]);
  });

  it('deleting a note deletes the whole thread, a reply to a reply included', async () => {
    const note = await addComment(await plainDocument(), {
      page: 1,
      at: { x: 20, y: 280 },
      text: 'Question',
      author: 'Reviewer',
    });
    const document = await PDFDocument.load(note.bytes);
    const page = document.getPage(0);
    const parent = page.node.Annots()?.get(0);
    const reply = annotate(document, page, {
      Subtype: 'Text',
      IRT: parent,
      Contents: PDFString.of('first'),
    });
    annotate(document, page, {
      Subtype: 'Text',
      IRT: reply,
      Contents: PDFString.of('MARKERREPLYTWOQ5'),
    });
    const removed = await removeComment(await document.save(), { id: note.detail.id });
    expect(forensicHits(removed.bytes, 'MARKERREPLYTWOQ5')).toBe(0);
  });

  it('Flatten removes sticky notes instead of baking their icons in or keeping their words', async () => {
    const added = await addComment(await plainDocument(), {
      page: 1,
      at: { x: 20, y: 280 },
      text: 'MARKERNOTEFLATQ5',
      author: 'Reviewer',
    });
    const result = await flattenAnnotations(added.bytes, {});
    expect(result.detail.notesRemoved).toBe(1);
    expect(result.detail.annotationsFlattened).toBe(0);
    expect(forensicHits(result.bytes, 'MARKERNOTEFLATQ5')).toBe(0);
  });

  it('a stream length stored as its own object does not survive as a leftover', async () => {
    const base = await plainDocument();
    const size = Number(/\/Size\s+(\d+)/.exec(Buffer.from(base).toString('latin1'))?.[1]);
    const withIndirectLength = appendRevision(
      base,
      [
        { number: size, body: '5' },
        { number: size + 1, body: `<< /Length ${size} 0 R >>\nstream\nhello\nendstream` },
        { number: size + 2, body: `<< /Author (x) /Extra ${size + 1} 0 R >>` },
      ],
      `/Info ${size + 2} 0 R `
    );
    const document = await loadPdf(withIndirectLength);
    const saved = await finish(document, 1, 1, null, 'document');
    expect((await fileStructure(saved.bytes)).unreachable).toBe(0);
  });

  it('Remove hidden information takes out a hidden form field and its value', async () => {
    const source = await plainDocument((document) => {
      const field = document.getForm().createTextField('internal');
      field.setText('MARKERHIDDENFIELDQ5');
      field.addToPage(document.getPage(0), { x: 10, y: 10, width: 120, height: 20 });
      field.acroField.getWidgets()[0]?.dict.set(PDFName.of('F'), PDFNumber.of(2));
    });
    expect(forensicHits(source, 'MARKERHIDDENFIELDQ5')).toBeGreaterThan(0);
    const result = await scrubMetadata(source, EVERYTHING);
    expect(forensicHits(result.bytes, 'MARKERHIDDENFIELDQ5')).toBe(0);
  });

  it('Remove hidden information takes out a form field that has no box on any page', async () => {
    const source = await plainDocument((document) => {
      const field = document.context.register(
        document.context.obj({
          T: PDFString.of('internal'),
          FT: 'Tx',
          V: PDFString.of('MARKERNOBOXQ5'),
        })
      );
      document.catalog.set(PDFName.of('AcroForm'), document.context.obj({ Fields: [field] }));
    });
    expect(forensicHits(source, 'MARKERNOBOXQ5')).toBeGreaterThan(0);
    const result = await scrubMetadata(source, EVERYTHING);
    expect(forensicHits(result.bytes, 'MARKERNOBOXQ5')).toBe(0);
  });

  it('filling a form works when another field has no box on any page', async () => {
    const source = await plainDocument((document) => {
      const field = document.getForm().createTextField('client');
      field.addToPage(document.getPage(0), { x: 10, y: 10, width: 120, height: 20 });
      const bare = document.context.register(
        document.context.obj({ T: PDFString.of('internal'), FT: 'Tx', V: PDFString.of('x') })
      );
      document.getForm().acroForm.addField(bare);
    }, false);
    const filled = await fillFormFields(source, { values: [{ name: 'client', value: 'Typed' }] });
    expect(filled.detail.applied).toBe(1);
    expect(await fileStructure(filled.bytes)).toEqual(CLEAN_STRUCTURE);
  });

  async function unseenWords(): Promise<Uint8Array> {
    return plainDocument(async (document) => {
      const font = await document.embedFont(StandardFonts.Helvetica);
      const page = document.getPage(0);
      page.drawText('MARKEROFFPAGEQ5', { x: 900, y: 900, size: 12, font });
      page.drawText('MARKERWHITEQ5', { x: 20, y: 40, size: 12, font, color: rgb(1, 1, 1) });
    });
  }

  it('Remove hidden information removes text off the page and white text by default', async () => {
    const result = await scrubMetadata(await unseenWords(), EVERYTHING);
    expect(forensicHits(result.bytes, 'MARKEROFFPAGEQ5')).toBe(0);
    expect(forensicHits(result.bytes, 'MARKERWHITEQ5')).toBe(0);
    expect(forensicHits(result.bytes, 'Ordinary page text')).toBeGreaterThan(0);
  });

  it('says where text is off the page or white when the attorney keeps it', async () => {
    const result = await scrubMetadata(await unseenWords(), { ...EVERYTHING, remove: [] });
    const said = result.detail.reported.join(' ');
    expect(said).toContain('Page 1 carries text or pictures placed outside the visible page');
    expect(said).toContain('Page 1 carries text nobody can see');
  });
});
