/**
 * Find in document. Runs through the viewer's one document search (the same
 * one behind ViewerApi.findText), so the hit list, the highlights, and anything
 * the redaction lane later marks all come from one search implementation with
 * one set of coordinates. A page too large to draw is left out of the search
 * and named once in the strip. The state itself is in find-store.ts, shared by
 * the toolbar box and the hit strip.
 */

import { digits } from '@shared/plural';
import { useCallback, useMemo } from 'react';
import { pagesLeftOutMessage } from '@shared/size-limits';
import { useViewerController } from '../../components/viewer';
import type { ViewerApi } from '../../components/viewer';
import { stepIndex } from './find-keys';
import { beginSearch, setFindQuery, useFindStore } from './find-store';
import type { TextMatch } from '@shared/types';

type Controller = ReturnType<typeof useViewerController>;

export interface FindState {
  query: string;
  setQuery(query: string): void;
  matches: TextMatch[];
  /** "Page 7 was left out: …" when the search had to go without a page; else null. */
  leftOut: string | null;
  /** Index into `matches`, or -1 when nothing is selected yet. */
  active: number;
  /** Plain-English progress while a long document is searched. */
  progress: string | null;
  hasSearched: boolean;
  /** What the hits on screen were found for. */
  searchedFor: string;
  /** True when the hits on screen are for exactly what is typed now. */
  isCurrent: boolean;
  search(): void;
  step(direction: 1 | -1): void;
  goTo(index: number): void;
}

function runSearch(api: ViewerApi | null, controller: Controller, query: string): void {
  if (api === null || query.trim() === '') return;
  const isLatest = beginSearch();
  const docId = api.docId;
  void controller
    .findReport(query, (page, total) => {
      if (isLatest())
        useFindStore.setState({ progress: `Searching page ${digits(page)} of ${digits(total)}` });
    })
    .then(({ matches, pagesLeftOut }) => {
      if (!isLatest()) return;
      useFindStore.setState({
        results: { docId, query, matches, pagesLeftOut },
        progress: null,
        active: matches.length > 0 ? 0 : -1,
      });
      if (matches[0] !== undefined) api.goToPage(matches[0].page, matches[0].quads[0]);
    })
    .catch(() => {
      if (!isLatest()) return;
      useFindStore.setState({
        results: { docId, query, matches: [], pagesLeftOut: [] },
        progress: null,
      });
    });
}

export function useFind(api: ViewerApi | null): FindState {
  const controller = useViewerController();
  const query = useFindStore((state) => state.query);
  const results = useFindStore((state) => state.results);
  const active = useFindStore((state) => state.active);
  const progress = useFindStore((state) => state.progress);
  const docId = api?.docId ?? null;
  const hasSearched = results.docId === docId && docId !== null;
  // Memoized so the hit list keeps its identity between renders: `goTo` and
  // `step` close over it, and a fresh [] each render would rebuild them both.
  const matches = useMemo(() => (hasSearched ? results.matches : []), [hasSearched, results]);

  const goTo = useCallback(
    (index: number) => {
      const match = matches[index];
      if (match === undefined || api === null) return;
      useFindStore.setState({ active: index });
      // The hit itself comes into view, not just the top of its page.
      api.goToPage(match.page, match.quads[0]);
    },
    [api, matches]
  );

  const search = useCallback(() => runSearch(api, controller, query), [api, controller, query]);

  const step = useCallback(
    (direction: 1 | -1) => {
      const next = stepIndex(active, direction, matches.length);
      if (next >= 0) goTo(next);
    },
    [active, goTo, matches.length]
  );

  return {
    query,
    setQuery: setFindQuery,
    matches,
    leftOut: hasSearched ? pagesLeftOutMessage(results.pagesLeftOut) : null,
    active: hasSearched ? active : -1,
    progress,
    hasSearched,
    searchedFor: results.query,
    isCurrent: hasSearched && results.query === query,
    search,
    step,
    goTo,
  };
}
