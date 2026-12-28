/**
 * Which requests hold a document while they run, and which wait for the ones
 * that do (`services/document-turns.ts`). Applied by `./guard.ts` to every
 * request; a channel in neither list only looks at the document as it stands.
 *
 * `turn-table.test.ts` checks this against the security policy: a channel that
 * changes an open document and is not listed here fails the build.
 */

import type { InvokeChannel } from '@shared/ipc';
import { documentTurns } from '../services/document-turns';

/** Save and Close hold too: a change landing halfway through a save would be marked saved. */
const HOLDS: ReadonlySet<InvokeChannel> = new Set<InvokeChannel>([
  'file:save',
  'file:saveAs',
  'file:close',
  'file:undo',
  'file:redo',
  'ops:reorder',
  'ops:rotate',
  'ops:delete',
  'ops:extract',
  'ops:insertBlank',
  'ops:insertFrom',
  'ops:bookmarksSet',
  'ops:scrubMetadata',
  'ops:flatten',
  'ops:fillForm',
  'stamp:bates',
  'stamp:exhibit',
  'stamp:slipSheet',
  'stamp:watermark',
  'stamp:pageNumbers',
  'stamp:signaturePlace',
  'stamp:textBox',
  'stamp:whiteout',
  'stamp:highlight',
  'ocr:run',
  'edit:replaceText',
  'edit:setCopies',
  'comments:add',
  'comments:update',
  'comments:remove',
]);

/** These make something new out of the document, or show it on paper: they need it at rest. */
const WAITS: ReadonlySet<InvokeChannel> = new Set<InvokeChannel>([
  'file:settled',
  'ops:split',
  'ops:merge',
  'redact:apply',
  'esign:createRequest',
  'esign:exportFillable',
  'export:run',
  'comments:exportSummary',
  'app:print',
  'leave:survey',
]);

export type TurnKind = 'holds' | 'waits' | 'free';

export function turnKindOf(channel: InvokeChannel): TurnKind {
  if (HOLDS.has(channel)) return 'holds';
  return WAITS.has(channel) ? 'waits' : 'free';
}

/** The documents a request is about: its id, or every open document a combine lists. */
function documentsIn(first: unknown): string[] {
  if (typeof first === 'string') return [first];
  const sources = (first as { sources?: { docId?: string }[] } | undefined)?.sources ?? [];
  return sources.flatMap(({ docId }) => docId ?? []);
}

/** Runs a request's handler in its turn. */
export async function inTurn<T>(
  channel: InvokeChannel,
  args: readonly unknown[],
  work: () => Promise<T>
): Promise<T> {
  const kind = turnKindOf(channel);
  const documents = kind === 'free' ? [] : documentsIn(args[0]);
  const [docId] = documents;
  if (docId === undefined) return work();
  if (kind === 'holds') return documentTurns.hold(docId, 'the last change', work);
  await documentTurns.settled(documents);
  return work();
}
