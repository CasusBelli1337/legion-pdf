/**
 * Words that only an earlier saved version of the file still holds.
 *
 * A file saved incrementally keeps every earlier revision in its bytes; a
 * reader shows the latest, a forensic tool shows all of them. pdf-lib parses
 * only the latest version of each object, so the census cannot see the old
 * ones. Instead the term is counted over the raw file and over the latest
 * revision alone (written fresh, nothing unreferenced): any surplus lives in
 * the history or in a deleted-but-present object.
 */

import type { TextCarrierHit } from '@shared/types';
import { loadPdf, savePdf } from '@core/ops';
import { countEachOccurrence } from './residue-scan';

export const HISTORY_WHERE = 'earlier saved version of the file (or a deleted part still in it)';

export async function historyHits(
  bytes: Uint8Array,
  terms: readonly string[]
): Promise<TextCarrierHit[]> {
  const latest = await savePdf(await loadPdf(bytes), 'latest version');
  const before = countEachOccurrence(bytes, terms);
  const after = countEachOccurrence(latest, terms);
  return terms
    .filter((term) => (before.get(term) ?? 0) > (after.get(term) ?? 0))
    .map((term) => ({ kind: 'other' as const, term, where: HISTORY_WHERE }));
}
