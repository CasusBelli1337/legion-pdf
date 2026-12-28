/**
 * The renderer's copy of the updater's state (main process, electron/services/
 * updater/), plus whether the popover is open. Main pushes every change on
 * `update:state`; connectUpdates() subscribes and pulls the state once, in case
 * a check finished before the footer mounted.
 */

import { create } from 'zustand';
import type { UpdateRelease, UpdateState } from '@shared/types';

/** The states that carry a release: the triangle is showing. */
export type ReleaseState = Extract<UpdateState, { release: UpdateRelease }>;

export function hasRelease(state: UpdateState): state is ReleaseState {
  return 'release' in state;
}

export interface UpdateStoreState {
  update: UpdateState;
  isOpen: boolean;
  setUpdate(update: UpdateState): void;
  setOpen(isOpen: boolean): void;
}

export const useUpdateStore = create<UpdateStoreState>((set) => ({
  update: { status: 'idle' },
  isOpen: false,
  // With no release there is no triangle to anchor to, so the popover closes too.
  setUpdate: (update) => set((state) => ({ update, isOpen: hasRelease(update) && state.isOpen })),
  setOpen: (isOpen) => set((state) => ({ isOpen: isOpen && hasRelease(state.update) })),
}));

/** Subscribes the store to main. Returns the unsubscribe for the effect's cleanup. */
export function connectUpdates(): () => void {
  const bridge = window.librarius.update;
  let pushed = false;
  const unsubscribe = bridge.onState((update) => {
    pushed = true;
    useUpdateStore.getState().setUpdate(update);
  });
  void bridge
    .getState()
    .then((update) => {
      // A push that arrived first is newer than this answer.
      if (!pushed) useUpdateStore.getState().setUpdate(update);
    })
    .catch(() => undefined);
  return unsubscribe;
}
