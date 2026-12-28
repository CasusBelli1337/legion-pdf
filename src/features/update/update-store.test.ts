import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UpdateState } from '@shared/types';

let push: (state: UpdateState) => void = () => undefined;
let answer: (state: UpdateState) => void = () => undefined;
const update = {
  onState: vi.fn((callback: (state: UpdateState) => void) => {
    push = callback;
    return () => undefined;
  }),
  getState: vi.fn(() => new Promise<UpdateState>((resolve) => (answer = resolve))),
};
vi.stubGlobal('window', { librarius: { update } });

const { connectUpdates, hasRelease, useUpdateStore } = await import('./update-store');

const release = { version: '0.8.1', notes: [] };

beforeEach(() => {
  useUpdateStore.setState({ update: { status: 'idle' }, isOpen: false });
});

describe('the triangle shows only while a release is known', () => {
  it.each<[UpdateState, boolean]>([
    [{ status: 'idle' }, false],
    [{ status: 'checking' }, false],
    [{ status: 'available', release }, true],
    [{ status: 'downloading', release, percent: 3 }, true],
    [{ status: 'ready', release }, true],
    [{ status: 'error', release, message: 'x' }, true],
  ])('%j → %s', (state, shown) => {
    expect(hasRelease(state)).toBe(shown);
  });

  it('cannot open the popover with nothing to show', () => {
    useUpdateStore.getState().setOpen(true);
    expect(useUpdateStore.getState().isOpen).toBe(false);
  });

  it('closes the popover if the release goes away', () => {
    useUpdateStore.getState().setUpdate({ status: 'available', release });
    useUpdateStore.getState().setOpen(true);
    useUpdateStore.getState().setUpdate({ status: 'idle' });
    expect(useUpdateStore.getState().isOpen).toBe(false);
  });

  it('keeps the popover open as a download moves along', () => {
    useUpdateStore.getState().setUpdate({ status: 'available', release });
    useUpdateStore.getState().setOpen(true);
    useUpdateStore.getState().setUpdate({ status: 'downloading', release, percent: 50 });
    expect(useUpdateStore.getState().isOpen).toBe(true);
  });
});

describe('connectUpdates', () => {
  it('takes the state main already had when the footer mounted', async () => {
    connectUpdates();
    answer({ status: 'available', release });
    await vi.waitFor(() => expect(useUpdateStore.getState().update.status).toBe('available'));
  });

  it('never lets that first answer overwrite a newer push', async () => {
    connectUpdates();
    push({ status: 'downloading', release, percent: 10 });
    answer({ status: 'available', release });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useUpdateStore.getState().update).toEqual({
      status: 'downloading',
      release,
      percent: 10,
    });
  });
});
