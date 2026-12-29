import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { IPC, invokeChannelsOf } from '@shared/ipc';
import type { InvokeRequest, InvokeResponse } from '@shared/ipc';
import type { CommentNote } from '@shared/types';

/**
 * The handlers are thin wrappers over core/comments (unit-tested there) and are
 * exercised in the live app — `ipcMain` (behind `./guard`) is not available here. What is checked
 * is the contract: every comments:* channel has a handler, list never writes,
 * and every change goes through the store with the undo tag.
 */
const MAIN_HANDLERS = resolve(import.meta.dirname, './comments.ts');
const REGISTRY = resolve(import.meta.dirname, './index.ts');

function sourceOf(path: string): string {
  return readFileSync(path, 'utf8');
}

describe('comments handler registration', () => {
  it('registers a handler for every comments:* channel the contract declares', () => {
    const source = sourceOf(MAIN_HANDLERS);
    const names = invokeChannelsOf('comments').map(
      (channel) => Object.entries(IPC.comments).find(([, value]) => value === channel)?.[0]
    );
    expect(names.sort()).toEqual(['add', 'exportSummary', 'list', 'remove', 'update']);
    for (const name of names) expect(source).toContain(`IPC.comments.${name}`);
    expect(source.match(/^\s*handle\(/gm)).toHaveLength(names.length);
  });

  it('is wired into the one registration seam', () => {
    expect(sourceOf(REGISTRY)).toContain('registerCommentHandlers(context);');
  });

  it('puts every change through the store, tagged, and never the list', () => {
    const source = sourceOf(MAIN_HANDLERS);
    expect(source).toContain(
      'await store.setBytes(docId, result.bytes, COMMENT_TAG, undefined, undefined, ADDS_ONLY)'
    );
    expect(source.match(/keep\(docId, await /g)).toHaveLength(3);
    expect(source).toContain('listComments(store.bytes(docId))');
    // The summary reads the bytes and writes a separate file; the document is untouched.
    expect(source).toContain('buildCommentSummary(store.bytes(docId), options');
  });

  it('answers the shapes the renderer builds the panel from', () => {
    expectTypeOf<InvokeResponse<'comments:list'>>().toEqualTypeOf<CommentNote[]>();
    type Added = InvokeRequest<'comments:add'>[1];
    expectTypeOf<Extract<Added, { at: unknown }>['at']>().toEqualTypeOf<{ x: number; y: number }>();
    expectTypeOf<Extract<Added, { quads: unknown }>['quote']>().toEqualTypeOf<string>();
    expectTypeOf<InvokeResponse<'comments:exportSummary'>['path']>().toEqualTypeOf<string | null>();
    expectTypeOf<
      InvokeResponse<'comments:remove'>['detail']['notesAfter']
    >().toEqualTypeOf<number>();
  });
});
