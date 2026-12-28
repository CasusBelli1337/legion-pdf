/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * `renderToStaticMarkup` shows a store as it was CREATED, not as it is now, so a
 * component drawn that way never shows the state a test has just set up. With
 *
 *   vi.mock('zustand', () => import('@renderer/lib/live-store.testkit'));
 *
 * every store answers with its present state instead.
 */

// The two halves by name: the package's front door is the module being replaced.
import { createStore } from 'zustand/vanilla';
import type { StateCreator, StoreApi } from 'zustand/vanilla';
import { useStore } from 'zustand/react';
import type { UseBoundStore } from 'zustand/react';

export { createStore, useStore };

export function create<T>(initializer: StateCreator<T>): UseBoundStore<StoreApi<T>> {
  const api = createStore<T>(initializer);
  api.getInitialState = api.getState;
  function useBound<U>(selector: (state: T) => U = (state) => state as unknown as U): U {
    return useStore(api, selector);
  }
  return Object.assign(useBound, api) as UseBoundStore<StoreApi<T>>;
}
