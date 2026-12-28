import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import type { ReplaceTextDetail, TextEditBlock, WordCopy } from '@shared/types';
import { coverReceipt } from '@renderer/features/stamps/cover-receipt';
import { editReceipt } from '@renderer/features/text/edit-notes';
import { CopiesStrip } from './copies-notice';
import { shownRecord, useCopiesStore, type CopiesRecord } from './copies-store';
import { copyLine, takeHint, takeLabel, takenReceipt } from './copies-text';

const BOOKMARK: WordCopy = {
  kind: 'bookmark',
  id: '12 0 R',
  text: 'I.  INTRODUCTION',
  proposed: 'I.',
};
const TOOLTIP: WordCopy = {
  kind: 'link',
  id: '30 0 R',
  text: 'Go to the Smith declaration',
  proposed: 'Go to the Doe declaration',
};

function record(after: CopiesRecord['after'], items: WordCopy[]): CopiesRecord {
  return { docId: 'doc-1', after, items, mark: 4, historySeq: 0 };
}

function strip(shown: CopiesRecord): string {
  return renderToStaticMarkup(createElement(CopiesStrip, { record: shown, busy: false }));
}

afterEach(() => {
  useCopiesStore.setState({ byDoc: {} });
});

describe('the receipt names what an edit or a cover left outside the page', () => {
  it('Edit text: says which bookmark followed the heading', () => {
    const block = { page: 1 } as TextEditBlock;
    const detail = {
      fontMode: 'document-font',
      notes: ['The bookmark “I. INTRODUCTION” was updated to match.'],
    } as ReplaceTextDetail;
    expect(editReceipt(block, detail)).toContain(
      'The bookmark “I. INTRODUCTION” was updated to match.'
    );
  });

  it('Cover and retype: says the covered words are still in the bookmark', () => {
    const notes = ['The covered words are still in the bookmark “I. INTRODUCTION”.'];
    expect(coverReceipt(1, { glyphsRemoved: 12, notes })).toContain(
      'The covered words are still in the bookmark “I. INTRODUCTION”.'
    );
  });
});

describe('the strip above the footer', () => {
  it('after an edit: each copy as it reads, with Update it and Leave it', () => {
    const html = strip(record('edit', [TOOLTIP]));
    expect(html).toContain('The old words are still in one more place');
    expect(html).toContain('A link&#x27;s tooltip still says “Go to the Smith declaration”.');
    expect(html).toContain('>Update it<');
    expect(html).toContain('>Leave it<');
  });

  it('after a cover: Remove from the bookmark and Open Bookmarks', () => {
    const html = strip(record('cover', [BOOKMARK]));
    expect(html).toContain('The covered words are still in the bookmark “I. INTRODUCTION”.');
    expect(html).toContain('>Remove from the bookmark<');
    expect(html).toContain('>Open Bookmarks<');
  });

  it('shows only for the document in front, and goes once that document is undone or redone', () => {
    const shown = record('cover', [BOOKMARK]);
    const byDoc = { 'doc-1': shown };
    expect(shownRecord(byDoc, 'doc-2', null)).toBeNull();
    expect(shownRecord(byDoc, 'doc-1', null)).toBe(shown);
    expect(shownRecord(byDoc, 'doc-1', { docId: 'doc-2', direction: 'undo', seq: 1 })).toBe(shown);
    expect(shownRecord(byDoc, 'doc-1', { docId: 'doc-1', direction: 'undo', seq: 1 })).toBeNull();
  });

  it('drops a copy once it is taken or left, and itself with the last one', () => {
    useCopiesStore.getState().remember(record('edit', [BOOKMARK, TOOLTIP]));
    useCopiesStore.getState().settle('doc-1', BOOKMARK);
    expect(useCopiesStore.getState().byDoc['doc-1']?.items).toEqual([TOOLTIP]);
    useCopiesStore.getState().settle('doc-1', TOOLTIP);
    expect(useCopiesStore.getState().byDoc['doc-1']).toBeUndefined();
  });
});

describe('the strip’s words', () => {
  it('says what each button will do, and the receipt after it', () => {
    expect(copyLine('edit', BOOKMARK)).toBe('A bookmark still says “I. INTRODUCTION”.');
    const sentence = { ...BOOKMARK, text: 'A. The Objections Are Not a Response.' };
    expect(copyLine('edit', sentence)).toBe(
      'A bookmark still says “A. The Objections Are Not a Response.”'
    );
    expect(takeLabel('edit', BOOKMARK)).toBe('Update it');
    expect(takeLabel('cover', TOOLTIP)).toBe('Remove from the tooltip');
    expect(takeHint(BOOKMARK)).toBe('It will say “I.”. Undo takes it back.');
    expect(takenReceipt(BOOKMARK, true)).toBe(
      'The bookmark “I. INTRODUCTION” now says “I.”. One Undo takes back this and the change ' +
        'before it. Save the document to keep it.'
    );
    expect(takenReceipt({ ...TOOLTIP, proposed: '' }, false)).toBe(
      "Removed the link's tooltip “Go to the Smith declaration”. Save the document to keep it."
    );
  });
});
