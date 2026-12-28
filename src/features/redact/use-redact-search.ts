/**
 * Search-based marking: find every instance of a term across the document, then
 * mark them all in one action. The hits come from the viewer's own text search,
 * so what gets marked is exactly what the attorney can see highlighted.
 *
 * The search also reports what it could NOT do (search-findings.ts): pages that
 * are pictures, hits it could only box roughly, and places that look related
 * to the term but were not hit – offered, never marked by themselves.
 */

import { useCallback, useState } from 'react';
import type { TextMatch } from '@shared/types';
import { useViewerController } from '@renderer/components/viewer';
import type { RelatedPlace, ViewerApi } from '@renderer/components/viewer';
import { useRedactionStore } from './redaction-store';
import { findingsOf, NO_FINDINGS } from './search-findings';
import type { SearchFindings, UnseenByPage } from './search-findings';
import { describeError } from '@renderer/lib/describe-error';

/** Which hits are hidden text, asked of main; a main that cannot say leaves the notes as they were. */
async function unseenFor(docId: string | null): Promise<UnseenByPage> {
  if (docId === null) return new Map();
  const pages = await window.librarius.ops.unseenText(docId).catch(() => []);
  return new Map(pages.map((page) => [page.page, page.boxes]));
}

export interface RedactSearch {
  query: string;
  setQuery(query: string): void;
  searching: boolean;
  /** True once a search has run, so "no results" can be told from "not yet". */
  searched: boolean;
  matches: TextMatch[];
  /** What the search could not cover, in plain sentences, and the related places on offer. */
  findings: SearchFindings;
  error: string | null;
  run(): void;
  /** Forget the hits (they were marked). What the search could not cover stays on show. */
  clear(): void;
  /** Mark related places the attorney chose, and take them off the offer list. */
  markRelated(places: readonly RelatedPlace[]): void;
  /** Scroll to a related place. */
  showRelated(place: RelatedPlace): void;
}

interface Found {
  matches: TextMatch[];
  findings: SearchFindings;
  searched: boolean;
  error: string | null;
}

const NOTHING: Found = { matches: [], findings: NO_FINDINGS, searched: false, error: null };

export function useRedactSearch(api: ViewerApi | null): RedactSearch {
  const controller = useViewerController();
  const markMatches = useRedactionStore((state) => state.markMatches);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found>(NOTHING);
  const [searching, setSearching] = useState(false);

  const clear = useCallback((): void => {
    setFound((current) => ({ ...NOTHING, findings: current.findings }));
  }, []);

  // Hits belong to the document they were found in. Adjusting during render
  // rather than in an effect keeps the panel from ever painting a stale count.
  const docId = api?.docId ?? null;
  const [lastDocId, setLastDocId] = useState(docId);
  if (lastDocId !== docId) {
    setLastDocId(docId);
    setFound(NOTHING);
  }

  const run = useCallback((): void => {
    const term = query.trim();
    if (api === null || term.length === 0 || searching) return;
    setSearching(true);
    void controller
      .surveyText(term)
      .then(async (survey) => {
        if (survey === null) throw new Error('The document is still opening. Try again.');
        const findings = findingsOf(survey, await unseenFor(api.docId));
        setFound({ matches: survey.matches, findings, searched: true, error: null });
      })
      .catch((cause: unknown) => {
        setFound({ ...NOTHING, searched: true, error: describeError(cause) });
      })
      .finally(() => setSearching(false));
  }, [api, controller, query, searching]);

  const markRelated = useCallback(
    (places: readonly RelatedPlace[]): void => {
      markMatches(places.map((place) => place.match));
      setFound((current) => ({
        ...current,
        findings: {
          ...current.findings,
          related: current.findings.related.filter((each) => !places.includes(each)),
        },
      }));
    },
    [markMatches]
  );

  const showRelated = useCallback((place: RelatedPlace): void => api?.goToPage(place.page), [api]);

  return { query, setQuery, searching, ...found, run, clear, markRelated, showRelated };
}
