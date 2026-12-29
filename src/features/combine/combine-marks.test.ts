/**
 * An open file with redaction marks that are not applied used to be combined as it
 * stood: the marked words were in the new document and nothing said so.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@renderer/app/store';
import { AT_REST } from '@renderer/app/at-rest.testkit';
import { useFormStore } from '@renderer/features/forms/form-store';
import {
  combineDocuments,
  insertPagesFromFile,
} from '@renderer/features/organize/organize-actions';
import { useRedactionStore } from '@renderer/features/redact/redaction-store';
import type { DocumentSession } from '@shared/types';
import { runCombine } from './combine-actions';
import { useCombineStore } from './combine-store';

const open = (id: string, fileName: string): DocumentSession => ({
  id,
  fileName,
  filePath: `C:\\Matters\\${fileName}`,
  bytes: new Uint8Array([1]),
  pageCount: 2,
  dirty: false,
});
const DUNE = open('dune', 'Dune.pdf');
const BRIEF = open('brief', 'Brief.pdf');
const MARK = { id: 'm', page: 1, rect: { x: 1, y: 1, width: 9, height: 9 } };
const REFUSAL =
  'Dune.pdf has redaction marks that are not applied yet. Apply or remove them, then combine.';

const landed = { pagesIn: 4, pagesOut: 4, detail: { notes: [], docId: 'new', fieldsRenamed: 0 } };
const ops = {
  merge: vi.fn(async () => landed),
  insertFrom: vi.fn(async () => landed),
  fillForm: vi.fn(async () => undefined),
};

beforeEach(() => {
  vi.clearAllMocks();
  const file = { ...AT_REST, read: async (id: string) => open(id, 'Combined.pdf') };
  vi.stubGlobal('window', { librarius: { ops, file, onProgress: () => () => undefined } });
  useAppStore.setState({ sessions: [DUNE, BRIEF], activeId: 'brief', error: null });
  useFormStore.setState({ edits: {} });
  // The marked document is not the one in front.
  useRedactionStore.setState({ docId: 'brief', marks: [], shelf: { dune: [MARK] } });
  useCombineStore.getState().clear();
});

describe('Combine Files', () => {
  it('refuses, names the file, and combines nothing', async () => {
    useCombineStore.getState().addSessions([BRIEF, DUNE]);
    await runCombine();
    expect(ops.merge).not.toHaveBeenCalled();
    expect(useCombineStore.getState()).toMatchObject({ busy: null, error: REFUSAL });
  });

  it('knows the file when it was picked from disk and is open in a tab', async () => {
    useCombineStore.getState().addPaths(['C:/matters/dune.pdf', 'C:/Matters/other.pdf']);
    await runCombine();
    expect(ops.merge).not.toHaveBeenCalled();
    expect(useCombineStore.getState().error).toBe(REFUSAL);
  });

  it('refuses before a typed answer is written, which could clear the mark', async () => {
    useFormStore.setState({ edits: { dune: { witness: 'Violet Dune' } } });
    useCombineStore.getState().addSessions([DUNE, BRIEF]);
    await runCombine();
    expect(ops.fillForm).not.toHaveBeenCalled();
    expect(useCombineStore.getState().error).toBe(REFUSAL);
  });

  it('goes on once the marks are gone', async () => {
    useRedactionStore.setState({ shelf: {} });
    useCombineStore.getState().addSessions([DUNE, BRIEF]);
    await runCombine();
    expect(ops.merge).toHaveBeenCalledOnce();
    expect(useCombineStore.getState().error).toBeNull();
  });
});

describe('the Organize Pages panel', () => {
  it('refuses its own Combine the same way', async () => {
    await expect(combineDocuments([{ docId: 'brief' }, { docId: 'dune' }])).rejects.toThrow(
      REFUSAL
    );
    expect(ops.merge).not.toHaveBeenCalled();
  });

  it('refuses to insert pages from a file that is open with marks', async () => {
    await expect(insertPagesFromFile('brief', 1, 'C:\\Matters\\Dune.pdf')).rejects.toThrow(
      'Dune.pdf has redaction marks that are not applied yet. Apply or remove them, then insert its pages.'
    );
    expect(ops.insertFrom).not.toHaveBeenCalled();
  });
});
