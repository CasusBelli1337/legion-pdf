/**
 * Typed answers wait in the renderer until something writes them down. Every
 * change that takes fields or pages away, or copies them out, has to write them
 * FIRST: afterwards the field is gone, the answer is lost from the page, and
 * the next save used to fail over a field the document no longer had.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession } from '@shared/types';
import { useAppStore } from '@renderer/app/store';
import { runCombine } from '../combine/combine-actions';
import { useCombineStore } from '../combine/combine-store';
import { clearedToStart } from '../export/start-gate';
import {
  deletePages,
  extractPages,
  flattenDocumentWith,
  splitDocument,
} from '../organize/organize-actions';
import { editsFor, useFormStore } from './form-store';
import { AT_REST } from '@renderer/app/at-rest.testkit';

const DOC: DocumentSession = {
  id: 'form',
  filePath: '/matters/form.pdf',
  fileName: 'form.pdf',
  bytes: new Uint8Array([1]),
  pageCount: 3,
  dirty: false,
};

const calls: string[] = [];
let refuses = false;

const landed = {
  pagesIn: 3,
  pagesOut: 2,
  detail: { notes: [], docId: 'new', partDocIds: ['new'] },
};
const op = (name: string) => async (): Promise<unknown> => {
  calls.push(name);
  return landed;
};

beforeEach(() => {
  calls.length = 0;
  refuses = false;
  useAppStore.setState({ sessions: [DOC], activeId: DOC.id, error: null });
  useFormStore.setState({ edits: { form: { nm: 'Perpetua Lindqvist' } }, fieldCounts: {} });
  const fillForm = async (): Promise<unknown> => {
    if (refuses) throw new Error('The value was not accepted.');
    return op('fillForm')();
  };
  const ops = {
    fillForm,
    delete: op('delete'),
    extract: op('extract'),
    split: op('split'),
    merge: op('merge'),
    flatten: async (): Promise<unknown> => {
      calls.push('flatten');
      return { ...landed, detail: { flattened: 1, removed: 0, links: 0 } };
    },
  };
  const file = { ...AT_REST, read: async (id: string) => ({ ...DOC, id, dirty: true }) };
  vi.stubGlobal('window', { librarius: { ops, file, onProgress: () => () => undefined } });
});

const flatten = (): Promise<void> =>
  flattenDocumentWith('form', async (work) => {
    await work().catch(() => undefined);
  });

describe('a change that would leave a typed answer with nowhere to go', () => {
  it.each([
    ['flatten', flatten],
    ['delete', () => deletePages('form', [2])],
    ['extract', () => extractPages('form', [1], false)],
    ['split', () => splitDocument('form', ['1-2'])],
  ])('writes the answers down before %s', async (name, change) => {
    await change();
    expect(calls).toEqual(['fillForm', name]);
    expect(editsFor('form')).toEqual({});
  });

  it('does not go ahead when the answers will not write', async () => {
    refuses = true;
    await flatten();
    expect(calls).toEqual([]);
    expect(editsFor('form')).toEqual({ nm: 'Perpetua Lindqvist' });
  });

  it('writes them before a combine that takes in the open form', async () => {
    useCombineStore.getState().clear();
    useCombineStore.getState().addSessions([DOC]);
    useCombineStore.getState().addPaths(['/matters/exhibit.pdf']);
    await runCombine();
    expect(calls).toEqual(['fillForm', 'merge']);
  });

  it('writes them before an export, and exports nothing when they will not write', async () => {
    await expect(clearedToStart('form', 3)).resolves.toBe(true);
    expect(calls).toEqual(['fillForm']);

    useFormStore.setState({ edits: { form: { nm: 'again' } } });
    refuses = true;
    await expect(clearedToStart('form', 3)).resolves.toBe(false);
    expect(useAppStore.getState().error).toContain('so nothing was exported.');
  });
});

describe('an answer whose field is no longer in the document', () => {
  it('is dropped, so it cannot stop every later save', () => {
    useFormStore.setState({ edits: { form: { nm: 'kept', nm_2: 'gone' } } });
    expect(useFormStore.getState().dropMissing('form', new Set(['nm']))).toBe(1);
    expect(editsFor('form')).toEqual({ nm: 'kept' });
    expect(useFormStore.getState().dropMissing('form', new Set(['nm']))).toBe(0);
  });
});
