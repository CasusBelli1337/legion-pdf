import { describe, expect, it } from 'vitest';
import { persistedSetting, type StorageLike } from '@renderer/lib/persisted-settings';
import { BATES_TAG, parseBatesHistory, type BatesRun } from './bates-history';
import { createBatesHistoryStore } from './bates-history-store';

function fakeStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

/** A fresh store over the same storage is what the next launch of the app sees. */
function launch(storage: StorageLike) {
  return createBatesHistoryStore(persistedSetting('bates-history', 1, parseBatesHistory, storage));
}

const VOLUME_1: BatesRun = {
  prefix: 'MER',
  suffix: '',
  first: 1,
  last: 4512,
  padWidth: 6,
  at: new Date(2026, 11, 11).toISOString(),
  fileName: 'vol1.pdf',
};
const VOLUME_2: BatesRun = { ...VOLUME_1, first: 4513, last: 4600, fileName: 'vol2.pdf' };
const tagOf = (run: BatesRun) =>
  `${BATES_TAG}${JSON.stringify({ prefix: run.prefix, suffix: run.suffix, first: run.first, last: run.last })}`;

describe('the Bates history store', () => {
  it('survives a restart', () => {
    const storage = fakeStorage();
    launch(storage).getState().record(VOLUME_1, 'doc-1');
    expect(launch(storage).getState().runs).toEqual([VOLUME_1]);
  });

  it('starts empty when nothing usable was stored', () => {
    const storage = fakeStorage();
    storage.setItem('legion-pdf:bates-history:v1', '{not json');
    expect(launch(storage).getState().runs).toEqual([]);
  });

  it('takes a run back out when its stamp is undone, and keeps it out after a restart', () => {
    const storage = fakeStorage();
    const store = launch(storage);
    store.getState().record(VOLUME_1, 'doc-1');
    store.getState().record(VOLUME_2, 'doc-1');
    store.getState().stepped({ direction: 'undo', tag: tagOf(VOLUME_2) });
    expect(store.getState().runs).toEqual([VOLUME_1]);
    expect(launch(storage).getState().runs).toEqual([VOLUME_1]);
  });

  it('puts the very same entry back on redo', () => {
    const store = launch(fakeStorage());
    store.getState().record(VOLUME_1, 'doc-1');
    store.getState().stepped({ direction: 'undo', tag: tagOf(VOLUME_1) });
    store.getState().stepped({ direction: 'redo', tag: tagOf(VOLUME_1) });
    expect(store.getState().runs).toEqual([VOLUME_1]);
    expect(store.getState().undone).toEqual([]);
  });

  it('ignores undo of anything that is not a Bates run', () => {
    const store = launch(fakeStorage());
    store.getState().record(VOLUME_1, 'doc-1');
    const before = store.getState();
    store.getState().stepped({ direction: 'undo', tag: 'exhibit:EXHIBIT A' });
    store.getState().stepped({ direction: 'undo' });
    store.getState().stepped({ direction: 'redo', tag: tagOf(VOLUME_2) });
    expect(store.getState()).toBe(before);
  });

  it('forgets a prefix and clears everything, both for good', () => {
    const storage = fakeStorage();
    const store = launch(storage);
    store.getState().record(VOLUME_1, 'doc-1');
    store.getState().record({ ...VOLUME_1, prefix: 'ASH' }, 'doc-1');
    store.getState().forget('MER');
    expect(
      launch(storage)
        .getState()
        .runs.map((run) => run.prefix)
    ).toEqual(['ASH']);
    store.getState().clear();
    expect(launch(storage).getState().runs).toEqual([]);
  });
});
