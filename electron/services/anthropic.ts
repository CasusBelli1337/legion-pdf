/**
 * Centurion's Anthropic provider: one conversation with the Messages API, and
 * Anthropic's failures in Centurion's words.
 *
 * The API key arrives as an argument from the keystore and is never logged,
 * echoed into an error, or written anywhere.
 */

import Anthropic, {
  APIConnectionError,
  APIError,
  AuthenticationError,
  BadRequestError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
} from '@anthropic-ai/sdk';
import type { AiAskRequest, AiMessage } from '@shared/types';
import { PROVIDERS } from '@shared/centurion-models';
import { anthropicClientOptions } from './anthropic-client-options';
import { CenturionError, failuresFor } from './centurion-errors';
import type {
  CenturionProvider,
  ConversationSetup,
  ProviderConversation,
  ProviderTurn,
  ToolCallAnswer,
  TurnStop,
} from './centurion-provider';
import { documentText } from './centurion-provider';
import type { CenturionToolDefinition } from './centurion-tool-schema';
import { devOverride } from './dev-overrides';

const failure = failuresFor(PROVIDERS.anthropic.name);

/**
 * Reading a filing is work where a missed clause matters more than a few
 * seconds, and the current Opus and Sonnet default to `medium`.
 */
const EFFORT = 'high';

/** The slice of the SDK stream this provider uses; keeps it fake-able. */
export interface AnthropicStream {
  on(event: 'text', listener: (delta: string, snapshot: string) => void): unknown;
  finalMessage(): Promise<Anthropic.Message>;
}

export interface AnthropicClient {
  messages: {
    stream(
      params: Anthropic.MessageStreamParams,
      options?: { signal?: AbortSignal }
    ): AnthropicStream;
  };
}

export interface AnthropicProviderOptions {
  apiKey: string;
  /** A Claude model id from `@shared/centurion-models`. */
  model: string;
  /** Injected in tests; production builds a real SDK client. */
  createClient?: (apiKey: string) => AnthropicClient;
}

function defaultClient(apiKey: string): AnthropicClient {
  return new Anthropic(anthropicClientOptions(apiKey, devOverride('ANTHROPIC_BASE_URL')));
}

function documentBlock(payload: AiAskRequest): Anthropic.TextBlockParam {
  return {
    type: 'text',
    text: documentText(payload),
    // The document is the stable prefix of every turn in this conversation;
    // the varying question sits after it, so the cache actually gets read.
    cache_control: { type: 'ephemeral' },
  };
}

function buildMessages(payload: AiAskRequest): Anthropic.MessageParam[] {
  const [first, ...rest] = payload.messages;
  if (first === undefined) throw failure('BAD_REQUEST');
  const head: Anthropic.MessageParam = {
    role: 'user',
    content: [documentBlock(payload), { type: 'text', text: first.content }],
  };
  return [head, ...rest.map((turn: AiMessage) => ({ role: turn.role, content: turn.content }))];
}

export function anthropicTools(tools: readonly CenturionToolDefinition[]): Anthropic.Tool[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
  }));
}

const STOPS: Readonly<Record<string, TurnStop>> = {
  tool_use: 'tools',
  max_tokens: 'clipped',
  refusal: 'declined',
  model_context_window_exceeded: 'too_long',
};

function turnOf(message: Anthropic.Message): ProviderTurn {
  const text = message.content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
  const toolCalls = message.content
    .filter((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use')
    .map((block) => ({ id: block.id, name: block.name, input: block.input }));
  return {
    text,
    toolCalls,
    stop: STOPS[message.stop_reason ?? 'end_turn'] ?? 'end',
    inputTokens: message.usage.input_tokens,
    outputTokens: message.usage.output_tokens,
  };
}

class AnthropicConversation implements ProviderConversation {
  private readonly messages: Anthropic.MessageParam[];

  constructor(
    private readonly client: AnthropicClient,
    private readonly model: string,
    private readonly setup: ConversationSetup
  ) {
    this.messages = buildMessages(setup.payload);
  }

  /** Tools ride on every turn of an ask that has them, so the cache prefix holds. */
  async next(
    maxTokens: number,
    onText: (delta: string) => void,
    signal?: AbortSignal
  ): Promise<ProviderTurn> {
    const { tools, system } = this.setup;
    const params: Anthropic.MessageStreamParams = {
      model: this.model,
      max_tokens: maxTokens,
      system,
      thinking: { type: 'adaptive' },
      output_config: { effort: EFFORT },
      ...(tools === null ? {} : { tools: anthropicTools(tools) }),
      messages: this.messages,
    };
    const stream = this.client.messages.stream(params, signal === undefined ? {} : { signal });
    stream.on('text', (delta: string) => onText(delta));
    const message = await stream.finalMessage();
    // The whole block list goes back, tool_use and any thinking blocks with it.
    if (message.stop_reason === 'tool_use') {
      this.messages.push({ role: 'assistant', content: message.content });
    }
    return turnOf(message);
  }

  answer(answers: ToolCallAnswer[]): void {
    this.messages.push({
      role: 'user',
      content: answers.map((answer) => ({
        type: 'tool_result',
        tool_use_id: answer.id,
        content: answer.content,
        is_error: answer.isError,
      })),
    });
  }
}

/** Prefer the API's own `error.message` over the SDK's `"400 {json}"` summary. */
function bodyMessage(error: APIError): string {
  const body = error.error as { error?: { message?: unknown } } | undefined;
  const reported = body?.error?.message;
  return typeof reported === 'string' ? reported : error.message;
}

/**
 * A 400 carries its meaning in words only. "Too long" and "no credit" are the
 * two an attorney can act on; a retention rule (some models need 30-day
 * retention on the account) reads as a model this account cannot use.
 */
function classifyBadRequest(error: BadRequestError): CenturionError {
  const text = bodyMessage(error).toLowerCase();
  if (text.includes('credit balance')) return failure('NO_CREDIT');
  if (text.includes('retention')) return failure('MODEL_UNAVAILABLE');
  const tooLong = text.includes('too long') || text.includes('context') || text.includes('token');
  return failure(tooLong ? 'CONTEXT_TOO_LONG' : 'BAD_REQUEST');
}

function classifyByStatus(error: unknown): CenturionError {
  const status = error instanceof APIError ? error.status : undefined;
  if (typeof status !== 'number') return failure('UNKNOWN');
  if (status === 401 || status === 403) return failure('BAD_KEY');
  if (status === 404) return failure('MODEL_UNAVAILABLE');
  if (status === 429) return failure('RATE_LIMIT');
  if (status === 413) return failure('CONTEXT_TOO_LONG');
  if (status >= 500) return failure('BUSY');
  return failure('UNKNOWN');
}

/** Maps an SDK failure onto the taxonomy. Typed classes first, status as backstop. */
export function classifyAnthropicError(error: unknown): CenturionError {
  if (error instanceof CenturionError) return error;
  if (error instanceof APIConnectionError) return failure('NETWORK');
  if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) {
    return failure('BAD_KEY');
  }
  if (error instanceof NotFoundError) return failure('MODEL_UNAVAILABLE');
  if (error instanceof RateLimitError) return failure('RATE_LIMIT');
  if (error instanceof BadRequestError) return classifyBadRequest(error);
  return classifyByStatus(error);
}

export function anthropicProvider(options: AnthropicProviderOptions): CenturionProvider {
  const client = (options.createClient ?? defaultClient)(options.apiKey);
  return {
    open: (setup) => new AnthropicConversation(client, options.model, setup),
    classify: classifyAnthropicError,
  };
}
