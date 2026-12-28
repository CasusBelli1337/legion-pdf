import { describe, expect, it } from 'vitest';
import { choiceOf, closePrompt, quitPrompt, unsavedOf } from './close-guard';
import type { OpenDocument, UnsavedDocument } from './close-guard';

/**
 * F-4. Live QA closed a dirty tab and the edit was gone with no dialog, no
 * toast, and no undo. Every branch below is a branch that decides whether an
 * attorney's work survives, so all of them are pinned here rather than
 * eyeballed in the app. The quit decision itself is in close-guard-quit.test.ts.
 */

function unsaved(fileName: string, overrides: Partial<UnsavedDocument> = {}): UnsavedDocument {
  return {
    id: fileName,
    fileName,
    filePath: `C:\\${fileName}`,
    edits: true,
    pendingMarks: 0,
    inRenderer: true,
    ...overrides,
  };
}

describe('the button the attorney pressed', () => {
  it('reads the three buttons in the order the prompt lists them', () => {
    expect(choiceOf(0)).toBe('save');
    expect(choiceOf(1)).toBe('discard');
    expect(choiceOf(2)).toBe('cancel');
  });

  // A dialog dismissed with Escape or closed by the window manager can answer
  // with an index that is not a button. That must never mean "discard".
  it('treats any other answer as a cancel', () => {
    expect(choiceOf(-1)).toBe('cancel');
    expect(choiceOf(7)).toBe('cancel');
  });
});

describe('the words on the close prompt', () => {
  const prompt = closePrompt('Smith Deposition.pdf');

  it('names the document being closed', () => {
    expect(prompt.message).toBe('Save your changes to Smith Deposition.pdf?');
  });

  it('offers exactly three choices, saving first and cancelling last', () => {
    expect(prompt.buttons).toEqual(['Save and close', 'Close without saving', 'Cancel']);
    expect(prompt.defaultId).toBe(0);
    expect(prompt.cancelId).toBe(2);
  });

  it('says in plain English what is lost, with no jargon', () => {
    expect(prompt.detail).toBe(
      'If you close without saving, the work you have done on this document is gone for good.'
    );
  });

  // "Save your changes?" is the wrong question when nothing changed: the risk
  // is text the attorney meant to destroy, and the prompt has to say that.
  it('names the marks when they are the only unsaved work', () => {
    const marksOnly = closePrompt('Smith Deposition.pdf', { edits: false, pendingMarks: 3 });
    expect(marksOnly.message).toBe(
      '3 redaction marks on Smith Deposition.pdf have not been applied.'
    );
    expect(marksOnly.detail).toBe(
      'Nothing has been redacted yet. If you close without applying them, the marks are gone ' +
        'for good.'
    );
    expect(marksOnly.buttons).toEqual([
      'Apply redactions first',
      'Close without applying',
      'Cancel',
    ]);
  });

  it('counts a single mark in the singular', () => {
    const one = closePrompt('Exhibit A.pdf', { edits: false, pendingMarks: 1 });
    expect(one.message).toBe('1 redaction mark on Exhibit A.pdf has not been applied.');
    expect(one.detail).toContain('without applying it, the mark is gone for good.');
  });

  it('mentions the marks beside other edits, so the redaction question is no surprise', () => {
    const both = closePrompt('Smith Deposition.pdf', { edits: true, pendingMarks: 2 });
    expect(both.message).toBe('Save your changes to Smith Deposition.pdf?');
    expect(both.detail).toContain('It also has 2 redaction marks that have not been applied');
    expect(both.buttons[0]).toBe('Save and close');
  });
});

describe('the words on the quit prompt', () => {
  it('names the one document when only one is unsaved', () => {
    const prompt = quitPrompt([unsaved('Exhibit A.pdf')]);
    expect(prompt.message).toBe('Save your changes to Exhibit A.pdf?');
    expect(prompt.buttons).toEqual(['Save and quit', 'Quit without saving', 'Cancel']);
  });

  it('summarises and then lists them when several are unsaved', () => {
    const prompt = quitPrompt([unsaved('A.pdf'), unsaved('B.pdf'), unsaved('C.pdf')]);
    expect(prompt.message).toBe('3 documents have unsaved changes.');
    expect(prompt.detail).toContain('A.pdf\nB.pdf\nC.pdf');
    expect(prompt.buttons).toEqual(['Save all and quit', 'Quit without saving', 'Cancel']);
  });

  it('names the marks when a clean document carrying them is all there is', () => {
    const prompt = quitPrompt([unsaved('Deposition.pdf', { edits: false, pendingMarks: 3 })]);
    expect(prompt.message).toBe('3 redaction marks on Deposition.pdf have not been applied.');
    expect(prompt.detail).toContain('If you quit without applying them, the marks are gone');
    expect(prompt.buttons).toEqual(['Apply redactions first', 'Quit without applying', 'Cancel']);
  });

  it('flags the marked document in the list when several are unsaved', () => {
    const prompt = quitPrompt([
      unsaved('Deposition.pdf', { edits: false, pendingMarks: 3 }),
      unsaved('Brief.pdf'),
    ]);
    expect(prompt.detail).toContain(
      'Deposition.pdf – 3 redaction marks not applied yet\nBrief.pdf'
    );
    expect(prompt.detail).toContain('You are asked about the redaction marks before anything');
  });
});

describe('what counts as unsaved at quit', () => {
  const open = (id: string, dirty: boolean): OpenDocument => ({
    id,
    fileName: `${id}.pdf`,
    filePath: `C:\\${id}.pdf`,
    dirty,
  });

  it('counts marks and typed answers the byte store cannot see', () => {
    const found = unsavedOf(
      [open('clean', false), open('marked', false), open('typed', false)],
      [
        { docId: 'clean', edits: false, pendingMarks: 0 },
        { docId: 'marked', edits: false, pendingMarks: 2 },
        { docId: 'typed', edits: true, pendingMarks: 0 },
      ]
    );
    expect(found.map((document) => document.id)).toEqual(['marked', 'typed']);
  });

  it('puts the marked document first, ahead of tab order', () => {
    const found = unsavedOf(
      [open('dirty', true), open('marked', true)],
      [
        { docId: 'dirty', edits: false, pendingMarks: 0 },
        { docId: 'marked', edits: false, pendingMarks: 1 },
      ]
    );
    expect(found.map((document) => document.id)).toEqual(['marked', 'dirty']);
  });

  it('falls back on the byte store alone when the window cannot answer', () => {
    const found = unsavedOf([open('dirty', true), open('clean', false)], null);
    expect(found).toEqual([
      {
        id: 'dirty',
        fileName: 'dirty.pdf',
        filePath: 'C:\\dirty.pdf',
        edits: true,
        pendingMarks: 0,
        inRenderer: false,
      },
    ]);
  });
});
