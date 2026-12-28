/**
 * The hit strip's one line of status: progress while a long document is
 * searched, then where the attorney is in the hits and what they are for.
 */

import type { FindState } from './use-find';

type StatusInput = Pick<
  FindState,
  'progress' | 'matches' | 'active' | 'hasSearched' | 'searchedFor'
>;

export function statusOf(find: StatusInput): string {
  if (find.progress !== null) return find.progress;
  const quoted = `"${find.searchedFor.trim()}"`;
  if (find.matches.length > 0) return `${find.active + 1} of ${find.matches.length} for ${quoted}`;
  return find.hasSearched ? `No matches for ${quoted}` : 'Type in the find box and press Enter';
}
