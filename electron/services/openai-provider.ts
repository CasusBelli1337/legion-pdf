/**
 * Centurion's OpenAI provider: one conversation with the Responses API, and
 * OpenAI's failures in Centurion's words.
 *
 * Nothing is stored on OpenAI's side (`store: false`): the conversation is
 * resent each turn, with the model's own reasoning items handed back encrypted
 * so a tool round trip keeps its train of thought.
 *
 * The API key arrives as an argument from the keystore and is never logged,
 * echoed into an error, or written anywhere.
 */

import OpenAI, {
  APIConnectionError,
  APIError,
  AuthenticationError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
} from 'openai';
import type {
  FunctionTool,
  Response,
  ResponseCreateParamsStreaming,
  ResponseInputItem,
  ResponseStreamEvent,
} from 'openai/resources/responses/responses';
import type { AiAskRequest, AiMessage } from '@shared/types';
import { PROVIDERS } from '@shared/centurion-models';
import { CenturionError, failuresFor } from './centurion-errors';
import type {
  CenturionProvider,
  ConversationSetup,
  ProviderConversation,
  ProviderTurn,
  ToolCallAnswer,
  ToolCallRequest,
  TurnStop,
} from './centurion-provider';
import { documentText } from './centurion-provider';
import type { CenturionToolDefinition } from './centurion-tool-schema';
import { devOverride } from './dev-overrides';
import { openAiClientOptions } from './openai-client-options';

const failure = failuresFor(PROVIDERS.openai.name);

/** The same care as the Anthropic side: a missed clause costs more than seconds. */
const EFFORT = 'high';

/** The slice of the SDK this provider uses; keeps it fake-able. */
export interface OpenAiClient {
  responses: {
    create(
      params: ResponseCreateParamsStreaming,
      options?: { signal?: AbortSignal }
    ): PromiseLike<AsyncIterable<ResponseStreamEvent>>;
  };
}

export interface OpenAiProviderOptions {
  apiKey: string;
  /** An OpenAI model id from `@shared/centurion-models`. */
  model: string;
  /** Injected in tests; production builds a real SDK client. */
  createClient?: (apiKey: string) => OpenAiClient;
}

function defaultClient(apiKey: string): OpenAiClient {
  return new OpenAI(openAiClientOptions(apiKey, devOverride('OPENAI_BASE_URL')));
}

function buildInput(payload: AiAskRequest): ResponseInputItem[] {
  const [first, ...rest] = payload.messages;
  if (first === undefined) throw failure('BAD_REQUEST');
  // The document leads every request unchanged, so OpenAI's automatic prompt
  // cache reads it on the follow-up turns.
  const head: ResponseInputItem = {
    role: 'user',
    content: [
      { type: 'input_text', text: documentText(payload) },
      { type: 'input_text', text: first.content },
    ],
  };
  return [head, ...rest.map((turn: AiMessage) => ({ role: turn.role, content: turn.content }))];
}

/**
 * Not `strict`: several tools have settings the model may leave out, which
 * strict mode cannot express. Every call is validated against the same schema
 * before a card is ever shown (`validateToolCall`).
 */
export function openAiTools(tools: readonly CenturionToolDefinition[]): FunctionTool[] {
  return tools.map((tool) => ({
    type: 'function',
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema,
    strict: false,
  }));
}

/** Arguments arrive as a JSON string; a broken one is left for validation to refuse. */
function parsedArguments(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

function toolCallsOf(response: Response): ToolCallRequest[] {
  const calls: ToolCallRequest[] = [];
  for (const item of response.output) {
    if (item.type !== 'function_call') continue;
    calls.push({ id: item.call_id, name: item.name, input: parsedArguments(item.arguments) });
  }
  return calls;
}

/**
 * The answer's words, read off the output items. `response.output_text` is a
 * convenience the SDK adds to a non-streamed reply only; on the stream's final
 * event it is absent (seen live, 2026-12-27).
 */
function textOf(response: Response): string {
  const parts: string[] = [];
  for (const item of response.output) {
    if (item.type !== 'message') continue;
    for (const part of item.content) if (part.type === 'output_text') parts.push(part.text);
  }
  return parts.join('');
}

function wasRefused(response: Response): boolean {
  return response.output.some(
    (item) => item.type === 'message' && item.content.some((part) => part.type === 'refusal')
  );
}

/** How the response ended. A cut-off one is never read as an answer (rule 3). */
function stopOf(response: Response, calls: ToolCallRequest[]): TurnStop {
  if (response.status === 'incomplete') {
    return response.incomplete_details?.reason === 'content_filter' ? 'declined' : 'clipped';
  }
  if (wasRefused(response)) return 'declined';
  return calls.length > 0 ? 'tools' : 'end';
}

/** A response that failed on OpenAI's side, after the request was accepted. */
function failedResponse(response: Response): CenturionError {
  const code = response.error?.code;
  if (code === 'rate_limit_exceeded') return failure('RATE_LIMIT');
  if (code === 'server_error') return failure('BUSY');
  return failure('UNKNOWN');
}

/** A mid-stream `error` event carries only a code and a sentence. */
function streamFailure(code: string | null): CenturionError {
  if (code === 'context_length_exceeded') return failure('CONTEXT_TOO_LONG');
  if (code === 'rate_limit_exceeded') return failure('RATE_LIMIT');
  if (code === 'insufficient_quota') return failure('NO_CREDIT');
  return failure('BUSY');
}

class OpenAiConversation implements ProviderConversation {
  private readonly input: ResponseInputItem[];

  constructor(
    private readonly client: OpenAiClient,
    private readonly model: string,
    private readonly setup: ConversationSetup
  ) {
    this.input = buildInput(setup.payload);
  }

  async next(
    maxTokens: number,
    onText: (delta: string) => void,
    signal?: AbortSignal
  ): Promise<ProviderTurn> {
    const { tools, system } = this.setup;
    const params: ResponseCreateParamsStreaming = {
      model: this.model,
      instructions: system,
      input: this.input,
      max_output_tokens: maxTokens,
      reasoning: { effort: EFFORT },
      store: false,
      include: ['reasoning.encrypted_content'],
      stream: true,
      ...(tools === null ? {} : { tools: openAiTools(tools) }),
    };
    const options = signal === undefined ? {} : { signal };
    const stream = await this.client.responses.create(params, options);
    const response = await finalResponse(stream, onText);
    const toolCalls = toolCallsOf(response);
    const stop = stopOf(response, toolCalls);
    // The model's own items go back as it wrote them, reasoning included, or
    // its next turn cannot tell what the results are answers to.
    if (stop === 'tools') this.input.push(...(response.output as ResponseInputItem[]));
    return {
      text: textOf(response),
      toolCalls,
      stop,
      inputTokens: response.usage?.input_tokens ?? 0,
      outputTokens: response.usage?.output_tokens ?? 0,
    };
  }

  answer(answers: ToolCallAnswer[]): void {
    for (const answer of answers) {
      this.input.push({
        type: 'function_call_output',
        call_id: answer.id,
        // The Responses API has no error flag on a result; the words carry it.
        output: answer.content,
      });
    }
  }
}

/**
 * Reads the stream to its last event. A stream that ends without one of the
 * three terminal events was cut off in transit, and is a failure: nothing
 * partial is ever handed back.
 */
async function finalResponse(
  stream: AsyncIterable<ResponseStreamEvent>,
  onText: (delta: string) => void
): Promise<Response> {
  for await (const event of stream) {
    if (event.type === 'response.output_text.delta') onText(event.delta);
    else if (event.type === 'response.completed') return event.response;
    else if (event.type === 'response.incomplete') return event.response;
    else if (event.type === 'response.failed') throw failedResponse(event.response);
    else if (event.type === 'error') throw streamFailure(event.code);
  }
  throw failure('NETWORK');
}

function codeOf(error: APIError): string {
  return typeof error.code === 'string' ? error.code : '';
}

function classifyByStatus(error: APIError): CenturionError {
  const { status } = error;
  if (typeof status !== 'number') return failure('UNKNOWN');
  if (status === 401 || status === 403) return failure('BAD_KEY');
  if (status === 404) return failure('MODEL_UNAVAILABLE');
  if (status === 413) return failure('CONTEXT_TOO_LONG');
  if (status === 429) return failure('RATE_LIMIT');
  if (status >= 500) return failure('BUSY');
  return failure('BAD_REQUEST');
}

/** OpenAI names its failures with a `code`; the typed classes are the backstop. */
const BY_CODE: Readonly<Record<string, Parameters<typeof failure>[0]>> = {
  insufficient_quota: 'NO_CREDIT',
  context_length_exceeded: 'CONTEXT_TOO_LONG',
  model_not_found: 'MODEL_UNAVAILABLE',
  invalid_api_key: 'BAD_KEY',
};

/** Maps an SDK failure onto the taxonomy. */
export function classifyOpenAiError(error: unknown): CenturionError {
  if (error instanceof CenturionError) return error;
  if (error instanceof APIConnectionError) return failure('NETWORK');
  if (!(error instanceof APIError)) return failure('UNKNOWN');
  const named = BY_CODE[codeOf(error)];
  if (named !== undefined) return failure(named);
  if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) {
    return failure('BAD_KEY');
  }
  if (error instanceof NotFoundError) return failure('MODEL_UNAVAILABLE');
  if (error instanceof RateLimitError) return failure('RATE_LIMIT');
  return classifyByStatus(error);
}

export function openAiProvider(options: OpenAiProviderOptions): CenturionProvider {
  const client = (options.createClient ?? defaultClient)(options.apiKey);
  return {
    open: (setup) => new OpenAiConversation(client, options.model, setup),
    classify: classifyOpenAiError,
  };
}
