import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SignatureAsset } from '@shared/types';
import { useEsignStore } from '@renderer/features/esign/request-store';
import { usePlacementStore } from '@renderer/features/signature/placement-store';
import { droppedNote, followPages } from './follow';
import { usePageMoveNotes } from './notes-store';

const SIGNATURE = {
  id: 'sig-1',
  name: 'P. Natarajan',
  widthPx: 300,
  heightPx: 100,
} as unknown as SignatureAsset;

describe('pending work follows its page', () => {
  const items = [
    { id: 'a', page: 1 },
    { id: 'b', page: 2 },
    { id: 'c', page: 3 },
  ];

  it('moves, drops with a removed page, and drops all on an unknown move', () => {
    expect(followPages(items, { map: [null, 1, 2] })).toEqual({
      kept: [
        { id: 'b', page: 1 },
        { id: 'c', page: 2 },
      ],
      dropped: 1,
      unfollowed: false,
    });
    expect(followPages(items, { unknown: true })).toEqual({
      kept: [],
      dropped: 3,
      unfollowed: true,
    });
    expect(followPages([], { unknown: true }).unfollowed).toBe(false);
  });

  it('says in plain words what went, and nothing when nothing did', () => {
    expect(
      droppedNote({ kept: [], dropped: 0, unfollowed: false }, 'signature', 'signatures')
    ).toBeNull();
    expect(
      droppedNote({ kept: [], dropped: 1, unfollowed: false }, 'signature', 'signatures')
    ).toBe(
      '1 signature was on a page that left the document, and went with it. If the page comes back, place it again.'
    );
    expect(
      droppedNote({ kept: [], dropped: 2, unfollowed: true }, 'signature', 'signatures')
    ).toContain('Nothing was applied');
  });
});

// Live QA 2026-12-27: a signature placed on page 2, then page 1 deleted, was
// burned onto the former page 3 at save. E-signature fields did the same.
describe('placed signatures and e-signature fields', () => {
  beforeEach(() => {
    usePlacementStore.setState({ placements: [], selectedId: null });
    useEsignStore.setState({
      signers: [],
      fields: [],
      sent: [],
      selectedFieldId: null,
      placing: null,
    });
  });

  it('a signature moves with its page, and only on its own document', () => {
    const place = usePlacementStore.getState().place;
    place('doc-1', SIGNATURE, 2, { x: 100, y: 100 });
    place('doc-2', SIGNATURE, 2, { x: 100, y: 100 });
    usePlacementStore.getState().followPages('doc-1', { map: [null, 1, 2] });
    const pages = usePlacementStore.getState().placements.map((each) => [each.docId, each.page]);
    expect(pages).toEqual([
      ['doc-1', 1],
      ['doc-2', 2],
    ]);
  });

  it('a signature on a deleted page goes with it and is deselected', () => {
    usePlacementStore.getState().place('doc-1', SIGNATURE, 1, { x: 100, y: 100 });
    const followed = usePlacementStore.getState().followPages('doc-1', { map: [null, 1] });
    expect(followed.dropped).toBe(1);
    expect(usePlacementStore.getState().placements).toEqual([]);
    expect(usePlacementStore.getState().selectedId).toBeNull();
  });

  it('an e-signature field moves with its page', () => {
    const rect = { x: 72, y: 100, width: 180, height: 24 };
    useEsignStore
      .getState()
      .addField('doc-1', { kind: 'signature', signerId: 's1', page: 2, rect, required: true });
    useEsignStore.getState().followPages('doc-1', { map: [1, 3] });
    expect(useEsignStore.getState().fields.map((field) => field.page)).toEqual([3]);
  });
});

describe('the notes the attorney reads', () => {
  it('are kept per document until put away, and forgotten when the document closes', () => {
    const notes = usePageMoveNotes.getState();
    notes.add('doc-1', 'first');
    notes.add('doc-1', 'second');
    notes.add('doc-2', 'other');
    expect(usePageMoveNotes.getState().notes['doc-1']).toEqual(['first', 'second']);
    usePageMoveNotes.getState().dismiss('doc-1');
    expect(usePageMoveNotes.getState().notes['doc-1']).toBeUndefined();
    usePageMoveNotes.getState().retainDocuments([]);
    expect(usePageMoveNotes.getState().notes).toEqual({});
  });
});

/**
 * Drift guard for `#seam:page-moves`: a store that keeps pending work pinned to
 * a page number must follow page moves, or a page operation strands that work
 * on the wrong page. Any store file that declares a `page: number` field and is
 * not on one of these lists fails here, with what to do about it.
 */
describe('every store that pins work to a page follows page moves', () => {
  const FOLLOWS = [
    'features/redact/redaction-store.ts',
    'features/signature/placement-store.ts',
    'features/esign/request-store.ts',
  ];
  /** Stores with a page number that is not pending work on that page (and why). */
  const EXEMPT = [
    'app/store.ts', // the page being looked at
    'features/comments/comments-store.ts', // comments live in the file's own bytes
    'features/organize/document-prompt.ts', // a "show me" spot on a receipt, never applied
    'features/text/text-presence.ts', // a page being read for words, nothing pending
  ];

  function storeFiles(dir: string, found: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) storeFiles(path, found);
      else if (/\.tsx?$/.test(name) && !/\.test\./.test(name)) found.push(path);
    }
    return found;
  }

  it('is on the list of followers, or exempt for a stated reason', () => {
    const root = join(import.meta.dirname, '..', '..');
    const pinned = storeFiles(root)
      .filter((path) => {
        const text = readFileSync(path, 'utf8');
        return /\bcreate</.test(text) && /\bpage: number\b/.test(text);
      })
      .map((path) => path.slice(root.length + 1).replaceAll('\\', '/'));
    const unlisted = pinned.filter((path) => !FOLLOWS.includes(path) && !EXEMPT.includes(path));
    expect(unlisted).toEqual([]);
    for (const path of FOLLOWS) {
      expect(readFileSync(join(root, path), 'utf8')).toContain('followPages');
    }
  });
});
