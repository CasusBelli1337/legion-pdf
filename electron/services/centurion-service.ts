/**
 * Centurion's ask, whichever company answers it. Streams an answer about the
 * open document and enforces engineering rule 3: every turn's ending is
 * inspected, and an answer cut off at the output ceiling is a FAILURE - retried
 * once at four times the ceiling, and then surfaced as an error. A clipped
 * answer is never returned or displayed as if it were complete.
 *
 * The provider (`centurion-provider.ts`) holds the conversation with its own
 * API; everything an attorney can see or approve is decided here, once.
 */

import { randomUUID } from 'node:crypto';
import type { AiAskRequest, AiAskResult, AiChunk } from '@shared/types';
import { PRODUCT_NAME } from '@shared/product';
import { CenturionError, plainFailure } from './centurion-errors';
import type { CenturionProvider, ProviderTurn } from './centurion-provider';
import { CENTURION_TOOLS, answerToolCalls } from './centurion-tool-protocol';
import type { CenturionToolHooks } from './centurion-tool-protocol';

/** Generous by design - the ceiling is free until it is actually used. */
export const MIN_MAX_TOKENS = 8192;

/** The hard output ceiling of every model on the list; the retry never asks for more. */
export const MAX_MAX_TOKENS = 128_000;

/** How much extra room the single automatic retry gets. */
export const RETRY_MULTIPLIER = 4;

/** How many tool round trips one ask may take before something is clearly wrong. */
export const MAX_TOOL_TURNS = 8;

/** What `AiAskResult.stopReason` says for an answer that ran out of room. */
const CLIPPED = 'max_tokens';

export const SYSTEM_PROMPT = [
  `You are Centurion, the document assistant inside ${PRODUCT_NAME}, a PDF workbench`,
  'used by a litigation attorney.',
  '',
  'You are given the text of the PDF the attorney has open, inside <document> tags. Each page',
  'starts with a [Page N] marker.',
  '',
  'How to answer:',
  '- Answer only from the document text you were given. If it does not say, say so plainly and',
  '  stop. Never fill the gap from general knowledge or from what a document like this usually says.',
  '- Cite the page for every fact you report, like this: (p. 14). Cite a range when a fact spans pages.',
  '- Write plain English for a practicing attorney. Lead with the answer, then the support. No',
  '  preamble, no restating the question, no closing offers of further help.',
  '- Quote exactly when the wording matters; never paraphrase inside quotation marks.',
  '- The text comes from a PDF and sometimes from OCR. If a passage is garbled or a page is blank,',
  '  name the page and move on rather than guessing at what it said.',
  '- You are reading the document, not advising on it. Give a legal opinion only if asked for one.',
  '',
  'Your answer is shown in a narrow side panel that renders Markdown. Keep it easy to scan: short',
  'paragraphs, a bulleted or numbered list for parallel items, bold only for the few words the',
  'attorney is looking for, and a table only for a real comparison of three columns or fewer. A',
  'short answer needs no heading.',
].join('\n');

/** Added to the system prompt only when the attorney has tools switched on. */
export const TOOL_PROMPT = [
  '',
  'You can also DO things to this document rather than only describe it. Your tools change the',
  'file the attorney has open: Bates numbers, watermarks, exhibit stamps, page numbers,',
  'bookmarks, proposed redactions, and e-signature fields.',
  '',
  '- Every call is shown to the attorney as a confirm card and does nothing until they approve it.',
  '  Propose the call rather than asking for permission in prose first.',
  '- Fill in every setting from the document and from what they asked for, and say which page you',
  '  read a prefix, an exhibit letter, or a section title off.',
  '- One call at a time. Read the result you are given before the next one, and say plainly what',
  '  changed once you are done.',
  '- If they decline a call, do not propose the same one again – ask what to change.',
  '- suggestRedactions only MARKS text for review in the Redact panel. It destroys nothing;',
  '  the attorney applies the redaction themselves.',
].join('\n');

/** Clamp a requested ceiling into [MIN_MAX_TOKENS, MAX_MAX_TOKENS]. */
export function clampCeiling(requested: number): number {
  if (!Number.isFinite(requested)) return MIN_MAX_TOKENS;
  return Math.min(MAX_MAX_TOKENS, Math.max(MIN_MAX_TOKENS, Math.trunc(requested)));
}

/**
 * A request that carries no document text would have the model answering from
 * nothing at all, which reads exactly like a real answer - so it is refused
 * before a single token is spent.
 */
function assertAskable(request: AiAskRequest): void {
  if (request.documentText.trim() === '') {
    throw new CenturionError(
      'BAD_REQUEST',
      'Centurion received no document text to read. Reopen the document and try again.'
    );
  }
  if (request.messages[0]?.role !== 'user') throw plainFailure('BAD_REQUEST');
}

export interface CenturionServiceOptions {
  provider: CenturionProvider;
  /** Injected in tests so attempt ids are predictable. */
  newRequestId?: () => string;
  /** Omit to offer no tools at all — the answers-only Centurion. */
  tools?: CenturionToolHooks;
}

export class CenturionService {
  private readonly provider: CenturionProvider;
  private readonly newRequestId: () => string;
  private readonly hooks: CenturionToolHooks | undefined;

  constructor(options: CenturionServiceOptions) {
    this.provider = options.provider;
    this.newRequestId = options.newRequestId ?? randomUUID;
    this.hooks = options.tools;
  }

  /**
   * Ask, streaming deltas out through `onChunk`. Each attempt streams under its
   * OWN requestId, so a retry after a clipped answer tells the panel to discard
   * the partial text rather than append to it.
   */
  async ask(
    payload: AiAskRequest,
    onChunk: (chunk: AiChunk) => void,
    signal?: AbortSignal
  ): Promise<AiAskResult> {
    let lastRequestId = '';
    const sink = (chunk: AiChunk): void => {
      lastRequestId = chunk.requestId;
      onChunk(chunk);
    };
    try {
      assertAskable(payload);
      const result = await this.run(payload, sink, signal);
      onChunk({ requestId: result.requestId, text: '', done: true });
      return result;
    } catch (error) {
      // The taxonomy code rides on the terminal chunk: an Error crossing IPC
      // arrives as a bare message string, and a code parsed back out of English
      // is a protocol waiting to drift.
      // Whatever the SDK threw when the request was cut, the reason is the stop.
      const failure =
        signal?.aborted === true ? plainFailure('CANCELED') : this.provider.classify(error);
      onChunk({ requestId: lastRequestId, text: '', done: true, code: failure.code });
      throw failure;
    }
  }

  /** One attempt, then at most one retry at RETRY_MULTIPLIER times the ceiling. */
  private async run(
    payload: AiAskRequest,
    onChunk: (chunk: AiChunk) => void,
    signal?: AbortSignal
  ): Promise<AiAskResult> {
    const ceiling = clampCeiling(payload.maxTokens);
    const first = await this.attempt(payload, ceiling, onChunk, signal);
    if (first.stopReason !== CLIPPED) return first;

    const retryCeiling = clampCeiling(ceiling * RETRY_MULTIPLIER);
    if (retryCeiling <= ceiling) throw plainFailure('CLIPPED');
    const retry = await this.attempt(payload, retryCeiling, onChunk, signal);
    if (retry.stopReason === CLIPPED) throw plainFailure('CLIPPED');
    return retry;
  }

  /**
   * One attempt, which may take several turns: the model answers, proposes a
   * tool call, waits for the attorney, reads the result, and carries on. Every
   * turn streams under the SAME requestId, because they are one answer.
   */
  private async attempt(
    payload: AiAskRequest,
    maxTokens: number,
    onChunk: (chunk: AiChunk) => void,
    signal?: AbortSignal
  ): Promise<AiAskResult> {
    const requestId = this.newRequestId();
    // An opening empty delta binds the panel to this attempt immediately, so the
    // typing indicator moves before the first token lands.
    onChunk({ requestId, text: '', done: false });

    const armed = payload.toolsEnabled === true && this.hooks !== undefined;
    const conversation = this.provider.open({
      payload,
      system: armed ? `${SYSTEM_PROMPT}\n${TOOL_PROMPT}` : SYSTEM_PROMPT,
      tools: armed ? CENTURION_TOOLS : null,
    });
    const onText = (delta: string): void => onChunk({ requestId, text: delta, done: false });
    const texts: string[] = [];
    const usage = { inputTokens: 0, outputTokens: 0 };

    for (let round = 0; round < MAX_TOOL_TURNS; round += 1) {
      // Checked between turns too: a stop while a card waits must not start another turn.
      if (signal?.aborted === true) throw plainFailure('CANCELED');
      const turn = await conversation.next(maxTokens, onText, signal);
      usage.inputTokens += turn.inputTokens;
      usage.outputTokens += turn.outputTokens;
      // Trimmed per turn: the join is what the attorney reads as one answer.
      const answer = turn.text.trim();
      if (answer !== '') texts.push(answer);

      if (turn.stop !== 'tools') {
        return { requestId, text: texts.join('\n\n'), stopReason: finished(turn), ...usage };
      }
      conversation.answer(await answerToolCalls(this.hooks, turn.toolCalls, requestId, onChunk));
    }
    throw new CenturionError(
      'UNKNOWN',
      'Centurion kept proposing actions without finishing. Start a new conversation and ask for one step at a time.'
    );
  }
}

/** The endings that fail an ask outright; a clipped one is left to the retry. */
function finished(turn: ProviderTurn): string {
  if (turn.stop === 'declined') throw plainFailure('DECLINED');
  if (turn.stop === 'too_long') throw plainFailure('CONTEXT_TOO_LONG');
  return turn.stop === 'clipped' ? CLIPPED : 'end_turn';
}
