// #seam:centurion-provider
/**
 * What Centurion needs from an AI company, and nothing more. The service
 * (`centurion-service.ts`) runs the ask: the clipped-answer retry, the tool
 * round trips, the confirm cards. A provider only knows how to hold one
 * conversation with its own API and say, in Centurion's words, how each turn
 * ended. Adding a provider is one file that implements this.
 */

import type { AiAskRequest } from '@shared/types';
import type { CenturionError } from './centurion-errors';
import type { CenturionToolDefinition } from './centurion-tool-schema';

/** One action the model asked for. `input` is unvalidated: the protocol checks it. */
export interface ToolCallRequest {
  id: string;
  name: string;
  input: unknown;
}

/** What the model is told about one of its calls. */
export interface ToolCallAnswer {
  id: string;
  content: string;
  isError: boolean;
}

/**
 * How a turn ended, in Centurion's terms. 'clipped' is the provider's output
 * ceiling (engineering rule 3: a failure to retry, never an answer).
 */
export type TurnStop = 'end' | 'tools' | 'clipped' | 'declined' | 'too_long';

export interface ProviderTurn {
  text: string;
  toolCalls: ToolCallRequest[];
  stop: TurnStop;
  inputTokens: number;
  outputTokens: number;
}

export interface ProviderConversation {
  /**
   * One model turn, streaming its words through `onText` as they arrive.
   * Aborting `signal` ends the request at the provider, so a stopped question
   * stops costing money and cannot answer into a later conversation.
   */
  next(
    maxTokens: number,
    onText: (delta: string) => void,
    signal?: AbortSignal
  ): Promise<ProviderTurn>;
  /** Hands back the results of the calls the last turn made, in the same order. */
  answer(answers: ToolCallAnswer[]): void;
}

export interface ConversationSetup {
  payload: AiAskRequest;
  system: string;
  /** Null when the attorney has tools switched off: offer the model nothing. */
  tools: readonly CenturionToolDefinition[] | null;
}

export interface CenturionProvider {
  /** A fresh conversation. A retry opens a new one, so nothing clipped carries over. */
  open(setup: ConversationSetup): ProviderConversation;
  /** Maps anything this provider's SDK throws onto the taxonomy. */
  classify(error: unknown): CenturionError;
}

/** The document, wrapped the same way for every provider. */
export function documentText(payload: AiAskRequest): string {
  return `<document context="${payload.contextLabel}">\n${payload.documentText}\n</document>`;
}
