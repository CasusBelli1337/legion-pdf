import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFRef } from 'pdf-lib';
import { annotationCounts } from '../ops/test-fixtures';
import { addComment, listComments, removeComment } from './index';
import { NOON, annotationDict, withAcrobatNote, withNote } from './note.testkit';

describe('removeComment', () => {
  it('takes the note and its popup off the page and out of the file', async () => {
    const added = await withNote();
    const [, before] = await annotationDict(added.bytes, added.detail.id);
    const popupRef = before.get(PDFName.of('Popup'));
    const result = await removeComment(added.bytes, { id: added.detail.id });
    const document = await PDFDocument.load(result.bytes, { updateMetadata: false });
    const [objectNumber] = added.detail.id.split('-').map(Number);

    expect(result.detail).toMatchObject({ notesBefore: 1, notesAfter: 0, page: 1 });
    expect(await listComments(result.bytes)).toEqual([]);
    expect(await annotationCounts(result.bytes)).toEqual([0, 0, 0]);
    expect(popupRef).toBeInstanceOf(PDFRef);
    expect(document.context.lookup(PDFRef.of(objectNumber ?? 0, 0))).toBeUndefined();
    expect(document.context.lookup(popupRef as PDFRef)).toBeUndefined();
  });

  it('removes only the named note when there are several', async () => {
    const first = await withNote('keep me');
    const second = await addComment(
      first.bytes,
      { page: 1, at: { x: 300, y: 300 }, text: 'delete me', author: 'Attorney' },
      NOON
    );
    const result = await removeComment(second.bytes, { id: second.detail.id });
    const notes = await listComments(result.bytes);

    expect(notes.map((note) => note.text)).toEqual(['keep me']);
    expect(await annotationCounts(result.bytes)).toEqual([2, 0, 0]);
  });

  it('takes replies with the note, and leaves unrelated annotations alone', async () => {
    const { bytes, id } = await withAcrobatNote();
    const result = await removeComment(bytes, { id });

    expect(result.detail).toMatchObject({ notesBefore: 2, notesAfter: 0 });
    expect(await listComments(result.bytes)).toEqual([]);
    expect(await annotationCounts(result.bytes)).toEqual([0, 1]);
  });

  it('refuses an id that is not in the document', async () => {
    const added = await withNote();
    await expect(removeComment(added.bytes, { id: '4242-0' })).rejects.toThrow(
      /no longer in this document/
    );
  });

  it('can be undone by the bytes it started from: the id comes back unchanged', async () => {
    const added = await withNote();
    await removeComment(added.bytes, { id: added.detail.id });
    const [note] = await listComments(added.bytes);

    expect(note?.id).toBe(added.detail.id);
  });
});
