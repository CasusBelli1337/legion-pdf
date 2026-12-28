/**
 * What Centurion says BEFORE it proposes an action belongs above the action's
 * card: "Before you approve: page 22 is privileged" under the Approve button
 * reads as an afterthought (live QA, 2026-12-27). The answer's words arrive as
 * one stream and are only filed as a turn when the answer ends, so the words
 * so far are filed early, as a draft, the moment a card appears.
 *
 * A draft is whole text from a finished model turn, never a clipped one: a
 * retry after a cut-off answer throws every draft away with the rest of that
 * attempt, and a failed answer keeps none.
 */

import type { CenturionEntry, CenturionTurn } from './centurion-store';

const isDraft = (entry: CenturionEntry): entry is CenturionTurn =>
  entry.kind === 'turn' && entry.draftOf !== undefined;

/** The words streamed so far, filed above the card that is about to appear. */
export function draftTurn(text: string, requestId: string, id: string): CenturionTurn | null {
  const content = text.trim();
  if (content === '') return null;
  return { kind: 'turn', id, role: 'assistant', content, draftOf: requestId };
}

export function withoutDrafts(entries: readonly CenturionEntry[]): CenturionEntry[] {
  return entries.filter((entry) => !isDraft(entry));
}

/**
 * The finished answer, filed without saying anything twice. The drafts are the
 * start of it; they become ordinary turns where they stand and only the rest is
 * added. If they are not the start (which would be a bug upstream), they are
 * dropped and the whole answer is filed, so the record is never wrong.
 */
export function fileAnswer(
  entries: readonly CenturionEntry[],
  answer: string,
  newTurn: (content: string) => CenturionTurn
): CenturionEntry[] {
  const said = entries.filter(isDraft).map((draft) => draft.content);
  const start = said.join('\n\n');
  if (said.length === 0 || !answer.startsWith(start)) {
    return [...withoutDrafts(entries), newTurn(answer)];
  }
  const kept = entries.map((entry) => {
    if (!isDraft(entry)) return entry;
    const { draftOf: _filed, ...plain } = entry;
    return plain;
  });
  const rest = answer.slice(start.length).trim();
  return rest === '' ? kept : [...kept, newTurn(rest)];
}
