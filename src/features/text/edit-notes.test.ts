import { describe, expect, it } from 'vitest';
import type { ReplaceTextDetail, TextEditBlock } from '@shared/types';
import { editReceipt, openingNote, planNote, nothingToEditNote } from './edit-notes';

const BLOCK: TextEditBlock = {
  page: 3,
  rect: { x: 0, y: 0, width: 10, height: 10 },
  lines: [],
  text: '',
  font: {
    documentFont: 'TimesNewRomanPSMT',
    sizePt: 12,
    colorHex: '#000000',
    bold: false,
    italic: false,
    designFamily: 'serif',
    reusable: true,
  },
  leadingPt: 14,
  alignment: 'left',
  measure: { left: 0, right: 10 },
  angle: 0,
};

const KEPT: ReplaceTextDetail = {
  fontMode: 'document-font',
  missingCharacters: [],
  linesBefore: 2,
  linesAfter: 2,
  overflowed: false,
  glyphsRemoved: 10,
  glyphsAdded: 12,
  notes: [],
};

describe('openingNote', () => {
  it('names the document font when it can be reused', () => {
    expect(openingNote(BLOCK)).toEqual({
      kind: 'info',
      text: "Editing in the document's own font, TimesNewRomanPSMT 12 pt.",
    });
  });

  it('warns, and names the stand-in, when it cannot', () => {
    const note = openingNote({ ...BLOCK, font: { ...BLOCK.font, reusable: false } });
    expect(note.kind).toBe('warn');
    expect(note.text).toContain('cannot be reused for new words');
    expect(note.text).toContain('Times 12 pt');
    expect(note.text).toContain('Words you leave alone keep their font.');
  });
});

describe('planNote', () => {
  it('names the characters that force a built-in face', () => {
    const note = planNote(BLOCK, {
      ...KEPT,
      fontMode: 'built-in-font',
      missingCharacters: ['é', 'Ж'],
      builtInFont: { family: 'times', bold: true },
    });
    expect(note.kind).toBe('warn');
    expect(note.text).toBe(
      'The document\'s font cannot type "é", "Ж", so the words that need it are set in Times bold.'
    );
  });

  it("passes the engine's remarks through and falls back to the opening note", () => {
    const longer = 'The paragraph is now 1 line longer than before.';
    expect(planNote(BLOCK, { ...KEPT, overflowed: true, notes: [longer] })).toEqual({
      kind: 'info',
      text: longer,
    });
    expect(planNote(BLOCK, KEPT)).toEqual(openingNote(BLOCK));
  });
});

describe('editReceipt', () => {
  it('says where, in which font, and reminds about saving', () => {
    expect(editReceipt(BLOCK, KEPT)).toBe(
      "Changed the paragraph on page 3 in the document's own font. Save the document to keep it."
    );
    expect(
      editReceipt(BLOCK, {
        ...KEPT,
        fontMode: 'built-in-font',
        missingCharacters: ['é'],
        builtInFont: { family: 'helvetica' },
        notes: ['The paragraph is now 1 line longer than before.'],
      })
    ).toBe(
      'Changed the paragraph on page 3; the document\'s font cannot type "é", so the words that need it are set in Helvetica. The paragraph is now 1 line longer than before. Save the document to keep it.'
    );
  });
});

describe('nothingToEditNote', () => {
  it('stays quiet while a page is unread, and when it has paragraphs to click', () => {
    expect(nothingToEditNote(undefined)).toBeNull();
    expect(nothingToEditNote({ page: 1, blocks: [], uneditable: 'none' })).toBeNull();
  });

  it('says why a page offers nothing, and what to use instead', () => {
    expect(nothingToEditNote({ page: 2, blocks: [], uneditable: 'scan' })).toBe(
      'Nothing to edit on this page: it is a scanned picture. Use Cover and retype instead.'
    );
    expect(nothingToEditNote({ page: 2, blocks: [], uneditable: 'blank' })).toContain('Add text');
    expect(nothingToEditNote({ page: 2, blocks: [], uneditable: 'graphic' })).toContain(
      'inside a graphic'
    );
    expect(nothingToEditNote({ page: 2, blocks: [], uneditable: 'unreadable' })).toContain(
      'could not read'
    );
  });
});
