/**
 * Every Centurion action in one place, as plain functions against the store -
 * the same shape as src/app/document-actions.ts, so a button, a keyboard
 * shortcut, and a retry all share one implementation.
 */

import type {
  AiAskResult,
  AiChunk,
  AiMessage,
  CenturionToolDecision,
  DocumentSession,
} from '@shared/types';
import { validateToolCall } from '@shared/centurion-tools';
import { STOPPED_NOTHING_CHANGED } from '@shared/progress';
import { useAppStore } from '@renderer/app/store';
import { extractDocumentText } from '@renderer/lib/extract-text';
import { marksOf, useRedactionStore } from '@renderer/features/redact/redaction-store';
import type { PdfRect, RedactionBox } from '@shared/types';
import type { ViewerApi } from '@renderer/components/viewer';
import { buildAskPayload, selectedPages } from './ask-payload';
import type { ContextSelection } from './ask-payload';
import { isTurn, threadOf, useCenturionStore } from './centurion-store';
import type { CenturionCard } from './centurion-store';
import { openRemedy } from './centurion-setup-actions';
import { readFailure } from './error-text';
import { markSuggestedTerms } from './redaction-handshake';
import { clearedToApprove } from './tool-long-job';
import { applySignatureFields } from '@renderer/features/esign/anchor-placement';

function store(): ReturnType<typeof useCenturionStore.getState> {
  return useCenturionStore.getState();
}

function byPage(entries: readonly { page: number; rect: PdfRect }[]): Map<number, PdfRect[]> {
  const pages = new Map<number, PdfRect[]>();
  for (const { page, rect } of entries) pages.set(page, [...(pages.get(page) ?? []), rect]);
  return pages;
}

const HISTORY_NOTICE =
  'Centurion left out earlier messages because it could not read all the text under the redaction marks.';

/**
 * What Centurion's reading leaves out or labels: text under pending redaction
 * marks is not sent at all, and text nobody can see goes labelled as hidden
 * (the same rule Remove hidden information uses). Main not answering leaves
 * the hidden text unlabelled, never the marked text sent.
 */
async function filtersFor(
  session: DocumentSession,
  marks: readonly RedactionBox[],
  previous: AiMessage[]
): Promise<{ history: AiMessage[]; withheld: Map<number, PdfRect[]> }> {
  const withheld = byPage(marks);
  if (previous.length === 0 || marks.length === 0) return { history: previous, withheld };
  const { withholdConversation } = await import('./conversation-withholding');
  const history = await withholdConversation(session.bytes, marks, previous);
  if (history === null) store().setHistoryNotice(session.id, HISTORY_NOTICE);
  return { history: history ?? [], withheld };
}

async function sendAsk(
  session: DocumentSession,
  selection: ContextSelection,
  previous: AiMessage[],
  question: string,
  toolsEnabled: boolean
): Promise<AiAskResult | null> {
  const docId = session.id;
  // Wherever they are held (the attorney may go to another tab), with any made during the wait.
  const seen = new Set<RedactionBox>(marksOf(useRedactionStore.getState(), docId));
  const unsubscribe = useRedactionStore.subscribe((state) => {
    for (const mark of marksOf(state, docId)) seen.add(mark);
  });
  try {
    store().startAsk(docId, question);
    const unseenPages = await window.librarius.ops.unseenText(docId).catch(() => []);
    const unseen = new Map(unseenPages.map((page) => [page.page, page.boxes]));
    for (;;) {
      if (store().stopping) return null;
      const marks = [...seen];
      const { history, withheld } = await filtersFor(session, marks, previous);
      const extracted = await extractDocumentText(session.bytes, selectedPages(selection), {
        withheld,
        unseen,
      });
      // Both readings can yield while the attorney draws, resizes or moves a mark.
      if (seen.size !== marks.length) continue;
      if (store().stopping) return null;
      const latest = useAppStore.getState().sessions.find((open) => open.id === docId);
      if (latest !== undefined && latest.bytes !== session.bytes) {
        throw new Error('The document changed while Centurion was reading it. Please ask again.');
      }
      const messages: AiMessage[] = [...history, { role: 'user', content: question }];
      return window.librarius.ai.ask(
        buildAskPayload(docId, messages, selection, extracted.text, toolsEnabled)
      );
    }
  } finally {
    unsubscribe();
  }
}

/**
 * The conversation so far in the wire shape, ready to check against the marks.
 * The new question is added after withholding. Confirm cards are UI entries,
 * not turns: what Centurion did is already in the answer it wrote about doing it.
 */
function conversation(docId: string): AiMessage[] {
  return threadOf(docId)
    .entries.filter(isTurn)
    .map((entry) => ({ role: entry.role, content: entry.content }));
}

function selectionFor(session: DocumentSession, currentPage: number): ContextSelection {
  const thread = threadOf(session.id);
  return {
    mode: thread.contextMode,
    from: thread.rangeFrom,
    to: thread.rangeTo,
    currentPage,
    pageCount: session.pageCount,
  };
}

/**
 * Extract the selected context, send it, and stream the answer back. The panel
 * shows movement throughout: `startAsk` flips the thread to "working", the
 * chunk subscription flips it to "streaming" on the first delta.
 */
export async function askCenturion(
  session: DocumentSession,
  currentPage: number,
  question: string
): Promise<void> {
  const trimmed = question.trim();
  if (trimmed === '' || store().askingDocId !== null) return;

  const selection = selectionFor(session, currentPage);
  const previous = conversation(session.id);
  const toolsEnabled = threadOf(session.id).toolsEnabled;
  try {
    const result = await sendAsk(session, selection, previous, trimmed, toolsEnabled);
    if (result === null) store().failAsk('');
    else store().finishAsk(result.text);
  } catch (error) {
    // A question the attorney stopped is not a failure to show or to remedy.
    const stopped = store().stopping;
    // The code came in on the terminal chunk; the rejection carries the sentence.
    const failure = readFailure(error, store().failureCode);
    store().failAsk(failure.message);
    if (!stopped) await openRemedy(failure);
  }
}

/**
 * "New conversation". While an answer is still arriving, the request itself is
 * ended in the main process: clearing the panel alone left it running, and its
 * words then appeared under the next question.
 */
export function newConversation(docId: string): void {
  const answering = store().askingDocId === docId;
  store().clearThread(docId);
  if (answering) void window.librarius.ai.cancel().catch(() => undefined);
}

/** Wire the chunk stream into the store. Call once; the return value unsubscribes. */
export function subscribeToChunks(): () => void {
  return window.librarius.ai.onChunk((chunk) => {
    store().applyChunk(chunk);
    void refreshAfterTool(chunk);
  });
}

/**
 * UI golden rule 3: a tool that rewrote the document has to show up in the
 * viewer without the attorney refreshing anything. Redaction marks and e-sign
 * fields change no bytes, so they need no re-read.
 */
async function refreshAfterTool(chunk: AiChunk): Promise<void> {
  const proposal = chunk.proposal;
  const docId = store().askingDocId;
  if (proposal?.result?.outcome !== 'done' || docId === null) return;
  if (proposal.name === 'suggestRedactions' || proposal.name === 'addSignatureFields') return;
  try {
    useAppStore.getState().replaceSession(await window.librarius.file.read(docId));
  } catch (error) {
    // The card already told the truth about what changed; the viewer catches up
    // on the next read rather than the attorney seeing a second error.
    useAppStore.getState().setError(readFailure(error).message);
  }
}

/** Tell main what the attorney chose. A card that cannot answer is settled here. */
async function answer(card: CenturionCard, decision: CenturionToolDecision): Promise<void> {
  try {
    await window.librarius.ai.toolDecision(card.requestId, card.id, decision);
  } catch (error) {
    store().settleCard(card.id, 'failed', readFailure(error).message);
  }
}

/**
 * Approve or skip one confirm card. Everything but redaction runs in the main
 * process against the document's bytes; redaction is marked here in the viewer
 * and never applied (engineering rule 2).
 */
export async function decideTool(
  card: CenturionCard,
  approved: boolean,
  api: ViewerApi | null
): Promise<void> {
  if (card.status !== 'pending') return;
  if (!approved) {
    store().settleCard(card.id, 'skipped', 'Skipped.');
    await answer(card, { verdict: 'rejected', detail: 'Skipped.' });
    return;
  }
  // Running from here, so a second press cannot ask again while the strip asks.
  store().markCardRunning(card.id);
  if (!(await clearedToApprove(card, store().askingDocId))) {
    store().settleCard(card.id, 'skipped', STOPPED_NOTHING_CHANGED);
    await answer(card, { verdict: 'rejected', detail: STOPPED_NOTHING_CHANGED });
    return;
  }
  if (card.name === 'suggestRedactions') {
    await markTerms(card, api);
    return;
  }
  if (card.name === 'addSignatureFields') {
    await placeSignatureFields(card, api);
    return;
  }
  // Main runs it and settles the card with its receipt on the next `ai:chunk`.
  await answer(card, 'approved');
}

async function markTerms(card: CenturionCard, api: ViewerApi | null): Promise<void> {
  if (api === null) {
    const detail = 'That document is not open in the viewer, so nothing could be marked.';
    store().settleCard(card.id, 'failed', detail);
    await answer(card, { verdict: 'rejected', detail });
    return;
  }
  try {
    const call = validateToolCall(card.name, card.input);
    if (call.name !== 'suggestRedactions') return;
    const outcome = await markSuggestedTerms(api, call.input.terms);
    store().settleCard(card.id, 'done', outcome.detail);
    await answer(card, { verdict: 'approved', detail: outcome.detail });
  } catch (error) {
    const message = readFailure(error).message;
    store().settleCard(card.id, 'failed', message);
    await answer(card, { verdict: 'rejected', detail: `Nothing was marked: ${message}` });
  }
}

/**
 * The other renderer-side tool: an approved `addSignatureFields` places
 * request fields in the E-Sign panel over the viewer's text search. A failure
 * still answers 'approved' with the reason — the model must hear what
 * happened, and a bare rejection would read as the attorney declining.
 */
async function placeSignatureFields(card: CenturionCard, api: ViewerApi | null): Promise<void> {
  if (api === null) {
    const detail = 'That document is not open in the viewer, so no fields could be placed.';
    store().settleCard(card.id, 'failed', detail);
    await answer(card, { verdict: 'approved', detail });
    return;
  }
  try {
    const call = validateToolCall(card.name, card.input);
    if (call.name !== 'addSignatureFields') return;
    const detail = await applySignatureFields(api, api.docId, call.input);
    store().settleCard(card.id, 'done', detail);
    await answer(card, { verdict: 'approved', detail });
  } catch (error) {
    const message = readFailure(error).message;
    store().settleCard(card.id, 'failed', message);
    await answer(card, { verdict: 'approved', detail: `No fields were placed: ${message}` });
  }
}
