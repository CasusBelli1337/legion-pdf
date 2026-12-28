import { describe, expect, it } from 'vitest';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFString,
} from 'pdf-lib';
import { annotationCounts, makeTestPdf } from '../ops/test-fixtures';
import { addComment, CommentNotFoundError, listComments, NOTE_FLAGS, updateComment } from './index';
import {
  LATER,
  NOON,
  annotationDict,
  letterPages,
  nameOf,
  withAcrobatNote,
  withNote,
} from './note.testkit';

describe('addComment', () => {
  it('writes a real /Text annotation with text, author, dates, icon and popup', async () => {
    const result = await withNote();
    const [document, note] = await annotationDict(result.bytes, result.detail.id);

    expect(nameOf(note, 'Subtype')).toBe('Text');
    expect(nameOf(note, 'Name')).toBe('Comment');
    expect(note.lookup(PDFName.of('Contents'), PDFHexString).decodeText()).toBe(
      'Check the date on this exhibit.'
    );
    expect(note.lookup(PDFName.of('T'), PDFHexString).decodeText()).toBe('Daniel R. Ashford');
    expect(note.lookup(PDFName.of('M'), PDFString).decodeDate().toISOString()).toBe(
      NOON.toISOString()
    );
    expect(note.lookup(PDFName.of('CreationDate'), PDFString).decodeDate()).toEqual(NOON);
    expect(note.lookup(PDFName.of('F'), PDFNumber).asNumber()).toBe(NOTE_FLAGS);

    const popup = note.lookup(PDFName.of('Popup'), PDFDict);
    expect(nameOf(popup, 'Subtype')).toBe('Popup');
    expect(popup.get(PDFName.of('Parent'))).toBe(document.getPage(0).node.Annots()?.get(0));

    const appearance = note.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N'));
    expect(appearance).toBeInstanceOf(PDFRawStream);
    const streamDict = (appearance as PDFRawStream).dict;
    expect(nameOf(streamDict, 'Subtype')).toBe('Form');
    expect(streamDict.lookup(PDFName.of('BBox'), PDFArray).asArray().map(String)).toEqual([
      '0',
      '0',
      '20',
      '20',
    ]);
  });

  it('leaves Print off so a note never comes out on the filed copy', () => {
    expect(NOTE_FLAGS & 4).toBe(0);
    expect(NOTE_FLAGS & 8).toBe(8);
    expect(NOTE_FLAGS & 16).toBe(16);
  });

  it('moves the note count by exactly one and the page /Annots by note + popup', async () => {
    const source = await makeTestPdf({ pages: letterPages(3) });
    const result = await addComment(
      source,
      { page: 2, at: { x: 50, y: 400 }, text: 'Hearsay?', author: 'Attorney' },
      NOON
    );

    expect(result.pagesIn).toBe(3);
    expect(result.pagesOut).toBe(3);
    expect(result.detail).toMatchObject({ page: 2, notesBefore: 0, notesAfter: 1 });
    expect(await annotationCounts(result.bytes)).toEqual([0, 2, 0]);
    expect(await listComments(result.bytes)).toHaveLength(1);
  });

  it('lists the note it wrote under the id it reported, with its position', async () => {
    const result = await withNote();
    const [note] = await listComments(result.bytes);

    expect(note).toEqual({
      id: result.detail.id,
      page: 1,
      at: { x: 100, y: 700 },
      kind: 'note',
      subtype: 'Text',
      boxes: [{ x: 100, y: 680, width: 20, height: 20 }],
      text: 'Check the date on this exhibit.',
      quote: null,
      author: 'Daniel R. Ashford',
      modified: NOON.toISOString(),
      created: NOON.toISOString(),
      replyTo: null,
      editable: true,
    });
  });

  it('keeps the id stable through another load and save of the same bytes', async () => {
    const result = await withNote();
    const document = await PDFDocument.load(result.bytes, { updateMetadata: false });
    const resaved = await document.save();
    const [note] = await listComments(resaved);

    expect(note?.id).toBe(result.detail.id);
  });

  it('round-trips text outside plain ASCII', async () => {
    const text = 'Ask about § 1983 – “qualified immunity” – and the 2nd Cir. cite.\nSecond line.';
    const result = await withNote(text);
    const [note] = await listComments(result.bytes);

    expect(note?.text).toBe(text);
  });

  it('keeps the icon on the paper when the click is at the very corner', async () => {
    const bytes = await makeTestPdf({ pages: letterPages(1) });
    const result = await addComment(
      bytes,
      { page: 1, at: { x: 612, y: 0 }, text: 'Corner', author: 'Attorney' },
      NOON
    );
    const [note] = await listComments(result.bytes);

    expect(note?.at).toEqual({ x: 592, y: 20 });
  });

  it('refuses a page the document does not have, loudly', async () => {
    const bytes = await makeTestPdf({ pages: letterPages(2) });
    for (const page of [0, 3, 1.5, Number.NaN]) {
      await expect(
        addComment(bytes, { page, at: { x: 10, y: 10 }, text: 'x', author: '' }, NOON)
      ).rejects.toThrow(/pages 1 through 2/);
    }
  });

  it('refuses a point off the page and an empty note', async () => {
    const bytes = await makeTestPdf({ pages: letterPages(1) });
    await expect(
      addComment(bytes, { page: 1, at: { x: 700, y: 10 }, text: 'x', author: '' }, NOON)
    ).rejects.toThrow(/outside page 1/);
    await expect(
      addComment(bytes, { page: 1, at: { x: 10, y: 10 }, text: '   \n ', author: '' }, NOON)
    ).rejects.toThrow(/Type the comment first/);
  });

  it('omits the author entry rather than writing an empty one', async () => {
    const bytes = await makeTestPdf({ pages: letterPages(1) });
    const result = await addComment(
      bytes,
      { page: 1, at: { x: 10, y: 300 }, text: 'x', author: '  ' },
      NOON
    );
    const [, note] = await annotationDict(result.bytes, result.detail.id);

    expect(note.has(PDFName.of('T'))).toBe(false);
    expect((await listComments(result.bytes))[0]?.author).toBe('');
  });

  it('refuses an empty file before touching anything', async () => {
    await expect(
      addComment(new Uint8Array(), { page: 1, at: { x: 1, y: 1 }, text: 'x', author: '' })
    ).rejects.toThrow(/empty/);
  });
});

describe('listComments', () => {
  it('reads notes another program wrote, replies included, and skips links', async () => {
    const { bytes, id, replyId } = await withAcrobatNote();
    const notes = await listComments(bytes);

    expect(notes.map((note) => note.id)).toEqual([id, replyId]);
    expect(notes[0]).toMatchObject({
      page: 2,
      at: { x: 300, y: 520 },
      text: 'Old wording',
      author: 'Opposing Counsel',
      modified: '2026-11-01T17:30:00.000Z',
      created: null,
      replyTo: null,
    });
    expect(notes[1]?.replyTo).toBe(id);
  });

  it('lists notes in page order', async () => {
    const first = await withNote('on page three', 3);
    const second = await addComment(
      first.bytes,
      { page: 1, at: { x: 40, y: 40 }, text: 'on page one', author: 'Attorney' },
      NOON
    );
    const notes = await listComments(second.bytes);

    expect(notes.map((note) => [note.page, note.text])).toEqual([
      [1, 'on page one'],
      [3, 'on page three'],
    ]);
  });

  it('answers an empty list for a document with no notes', async () => {
    expect(await listComments(await makeTestPdf({ pages: letterPages(1) }))).toEqual([]);
  });
});

describe('updateComment', () => {
  it('replaces the text, bumps the date, keeps the id, author and count', async () => {
    const added = await withNote();
    const result = await updateComment(
      added.bytes,
      { id: added.detail.id, text: 'Exhibit date confirmed.' },
      LATER
    );
    const [note] = await listComments(result.bytes);

    expect(result.detail).toMatchObject({ id: added.detail.id, notesBefore: 1, notesAfter: 1 });
    expect(note).toMatchObject({
      id: added.detail.id,
      text: 'Exhibit date confirmed.',
      author: 'Daniel R. Ashford',
      modified: LATER.toISOString(),
      created: NOON.toISOString(),
    });
  });

  it('drops the rich-text copy so Acrobat cannot show the old wording', async () => {
    const { bytes, id } = await withAcrobatNote();
    const result = await updateComment(bytes, { id, text: 'New wording' }, LATER);
    const [, note] = await annotationDict(result.bytes, id);

    expect(note.has(PDFName.of('RC'))).toBe(false);
    expect((await listComments(result.bytes))[0]?.text).toBe('New wording');
  });

  it('refuses an id that is not in the document, and an empty edit', async () => {
    const added = await withNote();
    await expect(updateComment(added.bytes, { id: '999-0', text: 'x' })).rejects.toBeInstanceOf(
      CommentNotFoundError
    );
    await expect(updateComment(added.bytes, { id: added.detail.id, text: ' ' })).rejects.toThrow(
      /Type the comment first/
    );
  });
});
