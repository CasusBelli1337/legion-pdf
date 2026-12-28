/**
 * Find's state, shared by the two halves of the feature that live in different
 * parts of the window: the toolbar box where the words are typed, and the
 * strip under the toolbar that lists the hits. Outside React, so both read the
 * same query and the same hits, and a search started in one shows in the other.
 */

import { create } from 'zustand';
import type { TextMatch } from '@shared/types';

export interface FindResults {
  /** Which document these hits belong to; a tab switch retires them. */
  docId: string | null;
  /** What was searched for. Words typed since then are a new search, not "next". */
  query: string;
  matches: TextMatch[];
  /** Pages too large to draw, which the search could not read. */
  pagesLeftOut: number[];
}

interface FindData {
  query: string;
  results: FindResults;
  /** Index into the hits, or -1 when nothing is selected yet. */
  active: number;
  /** Plain-English progress while a long document is searched. */
  progress: string | null;
  /** Bumped by every search, so one that finishes late cannot overwrite a newer one. */
  generation: number;
}

export const NO_RESULTS: FindResults = { docId: null, query: '', matches: [], pagesLeftOut: [] };

export const useFindStore = create<FindData>(() => ({
  query: '',
  results: NO_RESULTS,
  active: -1,
  progress: null,
  generation: 0,
}));

export function setFindQuery(query: string): void {
  useFindStore.setState({ query });
}

/** Starts a search and returns a check that it is still the newest one. */
export function beginSearch(): () => boolean {
  const generation = useFindStore.getState().generation + 1;
  useFindStore.setState({ generation, progress: 'Searching page 1' });
  return () => useFindStore.getState().generation === generation;
}
