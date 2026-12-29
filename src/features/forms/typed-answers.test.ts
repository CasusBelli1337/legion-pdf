/**
 * Typed answers wait in the renderer until something writes them down. Every
 * change that takes fields or pages away, or copies them out, has to write them
 * FIRST: afterwards the field is gone, the answer is lost from the page, and
 * the next save used to fail over a field the document no longer had.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession } from '@shared/types';
import { saveForExit } from '@renderer/app/exit-actions';
import { useAppStore } from '@renderer/app/store';
import { runCombine } from '../combine/combine-actions';
import { useCombineStore } from '../combine/combine-store';
import { clearedToStart } from '../export/start-gate';
import {
  combineDocuments,
  deletePages,
  extractPages,
  flattenDocumentWith,
  splitDocument,
} from '../organize/organize-actions';
import { editsFor, useFormStore } from './form-store';
import { commitFormValuesFor } from './save-filling';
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
const writes: unknown[] = [];
let writing: (() => Promise<void>) | undefined;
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
  writes.length = 0;
  writing = undefined;
  refuses = false;
  useAppStore.setState({ sessions: [DOC], activeId: DOC.id, error: null });
  useFormStore.setState({ edits: { form: { nm: 'Perpetua Lindqvist' } }, fieldCounts: {} });
  const fillForm = async (_id: string, options: unknown): Promise<unknown> => {
    if (refuses) throw new Error('The value was not accepted.');
    writes.push(options);
    await writing?.();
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
  const file = {
    ...AT_REST,
    read: async (id: string) => ({ ...DOC, id, dirty: true }),
    save: op('save'),
  };
  vi.stubGlobal('window', { librarius: { ops, file, onProgress: () => () => undefined } });
});

const flatten = (): Promise<void> =>
  flattenDocumentWith('form', async (work) => {
    await work().catch(() => undefined);
  });

function pauseWrite() {
  let start = (): void => undefined;
  let resume = (): void => undefined;
  const started = new Promise<void>((resolve) => (start = resolve));
  const reply = new Promise<void>((resolve) => (resume = resolve));
  writing = () => {
    start();
    return reply;
  };
  return { started, resume };
}

describe('typing while a save writes form answers', () => {
  it('keeps later edits and sends them on the next save', async () => {
    useFormStore.getState().replaceEdits('form', { nm: '5', other: 'Violet Dune' });
    const { started, resume } = pauseWrite();
    const save = commitFormValuesFor('form');
    await started;
    useFormStore.getState().replaceEdits('form', { nm: '50', other: 'Violet Dune', extra: '' });
    resume();

    await expect(save).resolves.toBe(true);
    expect(editsFor('form')).toEqual({ nm: '50', extra: '' });
    await expect(commitFormValuesFor('form')).resolves.toBe(true);
    expect(writes).toEqual([
      {
        values: [
          { name: 'nm', value: '5' },
          { name: 'other', value: 'Violet Dune' },
        ],
      },
      {
        values: [
          { name: 'nm', value: '50' },
          { name: 'extra', value: '' },
        ],
      },
    ]);
    expect(editsFor('form')).toEqual({});
  });

  it('keeps the tab open if a newer answer is still pending on Save and close', async () => {
    const { started, resume } = pauseWrite();
    const save = saveForExit('form', 'close');
    await started;
    useFormStore.getState().replaceEdits('form', { nm: 'Violet Dune' });
    resume();

    await expect(save).resolves.toBe(false);
    expect(calls).toEqual(['fillForm']);
    expect(editsFor('form')).toEqual({ nm: 'Violet Dune' });
  });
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

  it.each([
    ['flatten', flatten],
    ['delete', () => deletePages('form', [2])],
    ['extract', () => extractPages('form', [1], true)],
    ['split', () => splitDocument('form', ['1-2'])],
  ])('keeps the later answer when asked to %s', async (name, change) => {
    const { started, resume } = pauseWrite();
    const result = change().catch(() => undefined);
    await started;
    useFormStore.getState().replaceEdits('form', { nm: 'Violet Dune' });
    resume();

    await result;
    expect(calls).not.toContain(name);
    expect(editsFor('form')).toEqual({ nm: 'Violet Dune' });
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

  it.each(['combine tool', 'organize tool'])(
    'keeps later answers from every source in the %s',
    async (tool) => {
      const other = { ...DOC, id: 'other', filePath: '/matters/exhibit.pdf' };
      useAppStore.setState({ sessions: [DOC, other] });
      useFormStore.getState().replaceEdits('other', { nm: 'Violet Dune' });
      useCombineStore.getState().clear();
      useCombineStore.getState().addSessions([DOC, other]);
      writing = async () => {
        if (writes.length === 2) useFormStore.getState().replaceEdits('form', { nm: '50' });
      };

      if (tool === 'combine tool') {
        await runCombine();
      } else {
        await expect(combineDocuments([{ docId: DOC.id }, { docId: other.id }])).rejects.toThrow(
          'You changed a form answer'
        );
      }
      expect(calls).toEqual(['fillForm', 'fillForm']);
      expect(editsFor('form')).toEqual({ nm: '50' });
    }
  );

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
