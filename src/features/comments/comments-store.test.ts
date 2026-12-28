import { beforeEach, describe, expect, it } from 'vitest';
import type { CommentNote } from '@shared/types';
import {
  cancelDraft,
  endFlash,
  notesFor,
  openNote,
  resetComments,
  setCommentFilter,
  setDraftText,
  showNote,
  startDraft,
  syncComments,
  useCommentsStore,
} from './comments-store';

function note(id: string, page = 1): CommentNote {
  return {
    id,
    page,
    at: { x: 10, y: 20 },
    kind: 'note',
    subtype: 'Text',
    boxes: [{ x: 10, y: 0, width: 20, height: 20 }],
    text: `note ${id}`,
    quote: null,
    author: 'Attorney',
    modified: null,
    created: null,
    replyTo: null,
    editable: true,
  };
}

/** A list call the test settles by hand, to stage out-of-order answers. */
function deferredList() {
  const calls: Array<{ docId: string; resolve(notes: CommentNote[]): void }> = [];
  const list = (docId: string) =>
    new Promise<CommentNote[]>((resolve) => {
      calls.push({ docId, resolve });
    });
  return { calls, list };
}

describe('syncComments', () => {
  beforeEach(() => resetComments());

  it('lists the document once per bytes array, however often it is asked', async () => {
    const bytes = new Uint8Array([1]);
    let calls = 0;
    const list = () => {
      calls += 1;
      return Promise.resolve([note('5-0')]);
    };
    await syncComments('doc', bytes, list);
    await syncComments('doc', bytes, list);

    expect(calls).toBe(1);
    expect(useCommentsStore.getState()).toMatchObject({ docId: 'doc', source: bytes });
    expect(notesFor(useCommentsStore.getState(), 'doc').map((n) => n.id)).toEqual(['5-0']);
  });

  it('re-lists when the bytes change (an add, an undo), and the newest answer wins', async () => {
    const { calls, list } = deferredList();
    const before = new Uint8Array([1]);
    const after = new Uint8Array([2]);
    const first = syncComments('doc', before, list);
    const second = syncComments('doc', after, list);
    calls[1]?.resolve([note('5-0'), note('9-0')]);
    calls[0]?.resolve([note('5-0')]);
    await Promise.all([first, second]);

    expect(useCommentsStore.getState().notes.map((n) => n.id)).toEqual(['5-0', '9-0']);
    expect(useCommentsStore.getState().source).toBe(after);
  });

  it('never shows one document’s notes on another', async () => {
    await syncComments('first', new Uint8Array([1]), () => Promise.resolve([note('5-0')]));
    const { calls, list } = deferredList();
    const pending = syncComments('second', new Uint8Array([2]), list);

    expect(notesFor(useCommentsStore.getState(), 'second')).toEqual([]);
    expect(notesFor(useCommentsStore.getState(), 'first')).toEqual([]);
    calls[0]?.resolve([]);
    await pending;
    expect(useCommentsStore.getState().docId).toBe('second');
  });

  it('closes the open note when it is no longer in the document', async () => {
    await syncComments('doc', new Uint8Array([1]), () => Promise.resolve([note('5-0')]));
    openNote('5-0');
    await syncComments('doc', new Uint8Array([2]), () => Promise.resolve([note('5-0')]));
    expect(useCommentsStore.getState().openId).toBe('5-0');
    await syncComments('doc', new Uint8Array([3]), () => Promise.resolve([]));
    expect(useCommentsStore.getState().openId).toBeNull();
  });

  it('keeps the reason in plain English when the list cannot be read', async () => {
    await syncComments('doc', new Uint8Array([1]), () =>
      Promise.reject(new Error("Error invoking remote method 'comments:list': Error: broken file"))
    );
    expect(useCommentsStore.getState().error).toBe('The comments could not be read: broken file');
  });

  it('returns the same empty list every time, so selectors stay stable', () => {
    const state = useCommentsStore.getState();
    expect(notesFor(state, 'nothing')).toBe(notesFor(state, null));
  });
});

describe('the draft', () => {
  beforeEach(() => resetComments());

  it('moves with a second click and keeps what was typed; cancel clears it', () => {
    openNote('5-0');
    startDraft({ docId: 'doc', page: 1, at: { x: 1, y: 2 } });
    setDraftText('Ask about the date');
    startDraft({ docId: 'doc', page: 2, at: { x: 3, y: 4 } });

    expect(useCommentsStore.getState()).toMatchObject({
      draft: { page: 2, at: { x: 3, y: 4 } },
      draftText: 'Ask about the date',
      openId: null,
    });
    cancelDraft();
    expect(useCommentsStore.getState()).toMatchObject({ draft: null, draftText: '' });
  });
});

describe('pointing at a comment from the panel', () => {
  beforeEach(() => resetComments());

  it('opens it and flashes it, again on a second click of the same row', () => {
    startDraft({ docId: 'doc', page: 1, at: { x: 1, y: 2 } });
    showNote('5-0');
    const first = useCommentsStore.getState();
    expect(first).toMatchObject({ openId: '5-0', draft: null, flash: { id: '5-0' } });

    showNote('5-0');
    expect(useCommentsStore.getState().flash?.seq).toBe((first.flash?.seq ?? 0) + 1);
  });

  it('lets an old flash end without cutting a newer one short', () => {
    showNote('5-0');
    const old = useCommentsStore.getState().flash?.seq ?? 0;
    showNote('6-0');
    endFlash(old);
    expect(useCommentsStore.getState().flash?.id).toBe('6-0');
    endFlash(old + 1);
    expect(useCommentsStore.getState().flash).toBeNull();
  });

  it('keeps the filter for the document, and drops it for another one', async () => {
    await syncComments('doc', new Uint8Array([1]), () => Promise.resolve([]));
    setCommentFilter('Ashford');
    expect(useCommentsStore.getState().filter).toBe('Ashford');
    await syncComments('other', new Uint8Array([2]), () => Promise.resolve([]));
    expect(useCommentsStore.getState().filter).toBe('');
  });
});
