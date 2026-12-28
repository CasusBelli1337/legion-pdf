import { beforeEach, describe, expect, it } from 'vitest';
import { useEsignStore } from '@renderer/features/esign/request-store';
import { usePageMoveNotes } from '@renderer/features/page-moves/notes-store';
import { usePlacementStore } from '@renderer/features/signature/placement-store';
import { leftBehindNote, noteWhatStayedBehind } from './left-behind';

const SIGNATURE = {
  id: 'sig-1',
  label: 'Full signature',
  filePath: '/signatures/sig-1.png',
  widthPx: 300,
  heightPx: 100,
  createdAt: '2026-12-27T18:00:00.000Z',
};
const FIELD = {
  signerId: 's1',
  kind: 'signature' as const,
  page: 1,
  rect: { x: 1, y: 1, width: 90, height: 20 },
  required: true,
};
const notes = () => usePageMoveNotes.getState().notes;

beforeEach(() => {
  usePageMoveNotes.setState({ notes: {} });
  usePlacementStore.setState({ placements: [], selectedId: null });
  useEsignStore.setState({ signers: [], fields: [] });
});

describe('what a redacted copy does not carry', () => {
  it('says so on the copy when a signature was placed but not saved', () => {
    usePlacementStore.getState().place('source', SIGNATURE, 1, { x: 10, y: 10 });
    noteWhatStayedBehind('source', 'copy');
    expect(notes()).toEqual({
      copy: [
        'The signature you placed on the original is not on this redacted copy. ' +
          'Place it again here if it belongs on it.',
      ],
    });
  });

  it('counts e-signature fields too, each kind in its own sentence', () => {
    usePlacementStore.getState().place('source', SIGNATURE, 1, { x: 10, y: 10 });
    useEsignStore.getState().addField('source', FIELD);
    useEsignStore.getState().addField('source', { ...FIELD, page: 2 });
    noteWhatStayedBehind('source', 'copy');
    expect(notes().copy).toHaveLength(2);
    expect(notes().copy?.[1]).toBe(leftBehindNote(2, 'e-signature field'));
    expect(leftBehindNote(2, 'e-signature field')).toBe(
      'The 2 e-signature fields you placed on the original are not on this redacted copy. ' +
        'Place them again here if they belong on it.'
    );
  });

  it('says nothing when nothing was waiting, or it was on another document', () => {
    usePlacementStore.getState().place('other', SIGNATURE, 1, { x: 10, y: 10 });
    noteWhatStayedBehind('source', 'copy');
    expect(notes()).toEqual({});
  });
});
