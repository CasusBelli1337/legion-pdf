/**
 * Comments made by Acrobat, read and changed here: they must all be listed,
 * replies must point at what they answer, a grouped piece must not show as a
 * second comment, and editing or deleting one must leave every other
 * annotation exactly as it was.
 */

import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { annotationCounts } from '../ops/test-fixtures';
import { ACROBAT, acrobatCommentedPdf } from './acrobat-fixture.testkit';
import { listComments, removeComment, updateComment } from './index';

async function annotationDicts(bytes: Uint8Array): Promise<string[]> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  return document.getPages().flatMap((page) =>
    (page.node.Annots()?.asArray() ?? []).map((raw) => {
      const dict = document.context.lookup(raw, PDFDict);
      return `${raw.toString()} ${dict.toString()}`;
    })
  );
}

describe('comments written by Acrobat', () => {
  it('are all listed, and links and form fields are not', async () => {
    const { bytes } = await acrobatCommentedPdf();
    const notes = await listComments(bytes);

    expect(notes.map((note) => note.subtype)).toEqual([
      'Text',
      'Text',
      'Text',
      'Highlight',
      'FreeText',
      'Square',
      'Circle',
    ]);
    expect(notes.every((note) => note.page === 1)).toBe(true);
  });

  it('thread: a reply names the note it answers, a reply to a reply names that reply', async () => {
    const { bytes, noteId } = await acrobatCommentedPdf();
    const [note, reply, second] = await listComments(bytes);

    expect(note).toMatchObject({
      id: noteId,
      text: ACROBAT.stickyText,
      author: 'Dana Whitlock',
      replyTo: null,
    });
    expect(reply).toMatchObject({ text: ACROBAT.replyText, replyTo: noteId });
    expect(second).toMatchObject({ text: ACROBAT.replyToReplyText, replyTo: reply?.id });
  });

  it('read their dates with the time-zone offset Acrobat writes', async () => {
    const [note] = await listComments((await acrobatCommentedPdf()).bytes);
    expect(note?.modified).toBe('2026-12-01T18:30:00.000Z');
    expect(note?.created).toBe('2026-12-01T18:25:00.000Z');
  });

  it('show a highlight once, covering both of its grouped pieces', async () => {
    const { bytes, highlightId } = await acrobatCommentedPdf();
    const highlight = (await listComments(bytes)).find((note) => note.id === highlightId);

    expect(highlight).toMatchObject({
      kind: 'text-markup',
      text: ACROBAT.highlightText,
      quote: null,
      // Its own line, then its grouped piece's: one comment, both lines.
      boxes: [
        { x: 72, y: 640, width: 228, height: 12 },
        { x: 72, y: 624, width: 108, height: 12 },
      ],
    });
  });

  it('read a rich-text-only note as its plain words, entities decoded', async () => {
    const notes = await listComments((await acrobatCommentedPdf()).bytes);
    const square = notes.find((note) => note.subtype === 'Square');
    expect(square).toMatchObject({
      text: ACROBAT.richOnlyText,
      author: 'Ana Núñez',
      kind: 'other',
    });
  });

  it('mark a text box as not editable here, and refuse to edit it', async () => {
    const { bytes } = await acrobatCommentedPdf();
    const box = (await listComments(bytes)).find((note) => note.subtype === 'FreeText');

    expect(box?.editable).toBe(false);
    await expect(updateComment(bytes, { id: box?.id ?? '', text: 'Exhibit 5' })).rejects.toThrow(
      /text box/
    );
  });

  it('can be edited one at a time without touching any other annotation', async () => {
    const { bytes, noteId } = await acrobatCommentedPdf();
    const before = await annotationDicts(bytes);
    const edited = await updateComment(bytes, { id: noteId, text: 'Closing moved to Jan 9.' });
    const after = await annotationDicts(edited.bytes);

    const changed = after.filter((entry, index) => entry !== before[index]);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatch(new RegExp(`^${noteId.replace('-', ' ')} R`));
    expect(after).toHaveLength(before.length);
    const notes = await listComments(edited.bytes);
    expect(notes.find((note) => note.id === noteId)?.text).toBe('Closing moved to Jan 9.');
    expect(notes).toHaveLength(7);
  });

  it('delete a note with its whole reply chain and every popup, nothing else', async () => {
    const { bytes, noteId } = await acrobatCommentedPdf();
    const removed = await removeComment(bytes, { id: noteId });

    expect(removed.detail).toMatchObject({ notesBefore: 7, notesAfter: 4 });
    const left = await listComments(removed.bytes);
    expect(left.map((note) => note.subtype)).toEqual(['Highlight', 'FreeText', 'Square', 'Circle']);
    // 13 annotations on the page: the 3 notes and 2 popups go, 8 stay.
    expect(await annotationCounts(bytes)).toEqual([13, 0]);
    expect(await annotationCounts(removed.bytes)).toEqual([8, 0]);
  });

  it('delete a highlight with its grouped piece and its popup', async () => {
    const { bytes, highlightId } = await acrobatCommentedPdf();
    const removed = await removeComment(bytes, { id: highlightId });

    expect(removed.detail).toMatchObject({ notesBefore: 7, notesAfter: 6 });
    // The highlight, its popup and its grouped piece: 13 less 3.
    expect(await annotationCounts(removed.bytes)).toEqual([10, 0]);
    const document = await PDFDocument.load(removed.bytes, { updateMetadata: false });
    const subtypes = (document.getPage(0).node.Annots()?.asArray() ?? []).map((raw) =>
      document.context
        .lookup(raw, PDFDict)
        .lookupMaybe(PDFName.of('Subtype'), PDFName)
        ?.decodeText()
    );
    expect(subtypes.filter((subtype) => subtype === 'Highlight')).toEqual([]);
  });
});
