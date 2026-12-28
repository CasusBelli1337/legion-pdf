import {
  APIConnectionError,
  AuthenticationError,
  BadRequestError,
  InternalServerError,
  NotFoundError,
  RateLimitError,
} from 'openai';
import type {
  Response,
  ResponseCreateParamsStreaming,
  ResponseStreamEvent,
} from 'openai/resources/responses/responses';
import { describe, expect, it } from 'vitest';
import type { AiAskRequest, AiChunk, CenturionToolCall } from '@shared/types';
import { CenturionService, MIN_MAX_TOKENS, RETRY_MULTIPLIER } from './centurion-service';
import type { CenturionToolHooks } from './centurion-tool-protocol';
import { classifyOpenAiError, openAiProvider } from './openai-provider';
import type { OpenAiClient } from './openai-provider';

const MODEL = 'gpt-6.3-astra';

interface FakeTurn {
  deltas?: string[];
  /** `function_call` items this turn ends with. */
  calls?: { call_id: string; name: string; arguments: string }[];
  status?: 'completed' | 'incomplete';
  incompleteReason?: 'max_output_tokens' | 'content_filter';
  refusal?: boolean;
  /** End the stream without any terminal event, as a dropped connection does. */
  cutOff?: boolean;
}

function fakeResponse(turn: FakeTurn): Response {
  const text = (turn.deltas ?? []).join('');
  const part =
    turn.refusal === true ? { type: 'refusal', refusal: 'no' } : { type: 'output_text', text };
  return {
    status: turn.status ?? 'completed',
    incomplete_details: turn.incompleteReason ? { reason: turn.incompleteReason } : null,
    output: [
      { type: 'reasoning', id: 'rs_1', encrypted_content: 'sealed', summary: [] },
      { type: 'message', role: 'assistant', content: [part] },
      ...(turn.calls ?? []).map((call) => ({ type: 'function_call', ...call })),
    ],
    usage: { input_tokens: 100, output_tokens: 20 },
    error: null,
  } as unknown as Response;
}

async function* events(turn: FakeTurn): AsyncGenerator<ResponseStreamEvent> {
  for (const delta of turn.deltas ?? []) {
    yield { type: 'response.output_text.delta', delta } as ResponseStreamEvent;
  }
  if (turn.cutOff === true) return;
  const type = turn.status === 'incomplete' ? 'response.incomplete' : 'response.completed';
  yield { type, response: fakeResponse(turn) } as ResponseStreamEvent;
}

function fakeClient(turns: FakeTurn[]): {
  client: OpenAiClient;
  params: ResponseCreateParamsStreaming[];
} {
  const params: ResponseCreateParamsStreaming[] = [];
  let index = 0;
  const client: OpenAiClient = {
    responses: {
      create(request) {
        // A snapshot: the provider keeps appending to the same input array.
        params.push(structuredClone(request));
        const turn = turns[index++];
        if (turn === undefined) throw new Error('fake client ran out of turns');
        return Promise.resolve(events(turn));
      },
    },
  };
  return { client, params };
}

function payload(overrides: Partial<AiAskRequest> = {}): AiAskRequest {
  return {
    docId: 'doc-1',
    messages: [{ role: 'user', content: 'What is this document about?' }],
    maxTokens: MIN_MAX_TOKENS,
    documentText: '[Page 1]\nSettlement agreement between Acme and Beta.',
    contextLabel: 'the whole document, pages 1-1',
    ...overrides,
  };
}

function serviceFor(turns: FakeTurn[], tools?: CenturionToolHooks) {
  const recorder = fakeClient(turns);
  let counter = 0;
  const service = new CenturionService({
    provider: openAiProvider({
      apiKey: 'sk-not-a-real-key',
      model: MODEL,
      createClient: () => recorder.client,
    }),
    newRequestId: () => `req-${++counter}`,
    ...(tools === undefined ? {} : { tools }),
  });
  const chunks: AiChunk[] = [];
  return { service, chunks, params: recorder.params };
}

const BATES = { prefix: 'ACME', startNumber: 1, padWidth: 6, position: 'bottom-right' };

function hooks(ran: CenturionToolCall[]): CenturionToolHooks {
  return {
    summarize: () => 'Stamp ACME000001 on page 1.',
    confirm: () => Promise.resolve('approved' as const),
    execute: (call) => {
      ran.push(call);
      return Promise.resolve('Stamped 1 page.');
    },
  };
}

describe('Centurion over OpenAI', () => {
  it('streams the answer and returns it finished', async () => {
    const { service, chunks, params } = serviceFor([{ deltas: ['A settlement ', '(p. 1).'] }]);
    const result = await service.ask(payload(), (chunk) => chunks.push(chunk));
    expect(result.text).toBe('A settlement (p. 1).');
    expect(result.stopReason).toBe('end_turn');
    expect(chunks.map((chunk) => chunk.text).join('')).toBe('A settlement (p. 1).');
    expect(chunks.at(-1)).toMatchObject({ done: true });
    expect(params[0]?.model).toBe(MODEL);
  });

  it('stores nothing at OpenAI and never sends the document id', async () => {
    const { service, params } = serviceFor([{ deltas: ['ok'] }]);
    await service.ask(payload(), () => undefined);
    const sent = params[0];
    expect(sent?.store).toBe(false);
    expect(sent?.include).toEqual(['reasoning.encrypted_content']);
    expect(sent?.tools).toBeUndefined();
    expect(JSON.stringify(sent)).not.toContain('doc-1');
    expect(JSON.stringify(sent?.input)).toContain('Settlement agreement between Acme and Beta.');
  });

  it('treats an answer cut off at the ceiling as a failure and retries with more room', async () => {
    const { service, chunks, params } = serviceFor([
      { deltas: ['partial'], status: 'incomplete', incompleteReason: 'max_output_tokens' },
      { deltas: ['whole answer'] },
    ]);
    const result = await service.ask(payload(), (chunk) => chunks.push(chunk));
    expect(result.text).toBe('whole answer');
    expect(params[1]?.max_output_tokens).toBe(MIN_MAX_TOKENS * RETRY_MULTIPLIER);
    // The clipped attempt streamed under its own id, so the panel throws it away.
    expect(new Set(chunks.map((chunk) => chunk.requestId))).toEqual(new Set(['req-1', 'req-2']));
  });

  it('hard-fails rather than returning an answer that was clipped twice', async () => {
    const clipped: FakeTurn = {
      deltas: ['x'],
      status: 'incomplete',
      incompleteReason: 'max_output_tokens',
    };
    const { service, chunks } = serviceFor([clipped, clipped]);
    await expect(service.ask(payload(), (chunk) => chunks.push(chunk))).rejects.toMatchObject({
      code: 'CLIPPED',
    });
    expect(chunks.at(-1)).toMatchObject({ done: true, code: 'CLIPPED' });
  });

  it('reports a filtered or refused answer as declined', async () => {
    for (const turn of [
      { status: 'incomplete', incompleteReason: 'content_filter' } as FakeTurn,
      { refusal: true } as FakeTurn,
    ]) {
      const { service } = serviceFor([turn]);
      await expect(service.ask(payload(), () => undefined)).rejects.toMatchObject({
        code: 'DECLINED',
      });
    }
  });

  it('fails a stream that stops without finishing, instead of showing what arrived', async () => {
    const { service } = serviceFor([{ deltas: ['half an ans'], cutOff: true }]);
    await expect(service.ask(payload(), () => undefined)).rejects.toMatchObject({
      code: 'NETWORK',
    });
  });

  it('proposes a tool, runs it once approved, and hands the receipt back with its reasoning', async () => {
    const ran: CenturionToolCall[] = [];
    const { service, chunks, params } = serviceFor(
      [
        { calls: [{ call_id: 'call_1', name: 'applyBates', arguments: JSON.stringify(BATES) }] },
        { deltas: ['Stamped.'] },
      ],
      hooks(ran)
    );
    const result = await service.ask(payload({ toolsEnabled: true }), (chunk) =>
      chunks.push(chunk)
    );
    expect(result.text).toBe('Stamped.');
    expect(ran).toHaveLength(1);
    expect(ran[0]).toMatchObject({ name: 'applyBates', input: { prefix: 'ACME' } });
    expect(chunks.some((chunk) => chunk.proposal?.result?.outcome === 'done')).toBe(true);

    expect(params[0]?.tools).toHaveLength(7);
    const second = JSON.stringify(params[1]?.input);
    expect(second).toContain('"type":"reasoning"');
    expect(second).toContain('"type":"function_call"');
    expect(second).toContain('"type":"function_call_output"');
    expect(second).toContain('Stamped 1 page.');
  });

  it('refuses arguments that are not valid JSON without ever showing a card', async () => {
    const ran: CenturionToolCall[] = [];
    const { service, chunks, params } = serviceFor(
      [
        { calls: [{ call_id: 'call_1', name: 'applyBates', arguments: '{"prefix": "AC' }] },
        { deltas: ['Sorry.'] },
      ],
      hooks(ran)
    );
    await service.ask(payload({ toolsEnabled: true }), (chunk) => chunks.push(chunk));
    expect(ran).toHaveLength(0);
    expect(chunks.some((chunk) => chunk.proposal !== undefined)).toBe(false);
    expect(JSON.stringify(params[1]?.input)).toContain('function_call_output');
  });
});

describe('OpenAI failures in plain English', () => {
  const headers = new Headers();
  const coded = (code: string) => ({ error: { code, message: code } });

  it('maps SDK failures onto the taxonomy', () => {
    const cases: [unknown, string][] = [
      [new APIConnectionError({ message: 'offline' }), 'NETWORK'],
      [new AuthenticationError(401, coded('invalid_api_key').error, 'bad key', headers), 'BAD_KEY'],
      [
        new RateLimitError(429, coded('rate_limit_exceeded').error, 'slow down', headers),
        'RATE_LIMIT',
      ],
      [
        new RateLimitError(429, coded('insufficient_quota').error, 'no quota', headers),
        'NO_CREDIT',
      ],
      [
        new NotFoundError(404, coded('model_not_found').error, 'no model', headers),
        'MODEL_UNAVAILABLE',
      ],
      [
        new BadRequestError(400, coded('context_length_exceeded').error, 'too long', headers),
        'CONTEXT_TOO_LONG',
      ],
      [new BadRequestError(400, coded('other').error, 'bad', headers), 'BAD_REQUEST'],
      [new InternalServerError(503, coded('server_error').error, 'down', headers), 'BUSY'],
      [new Error('something else'), 'UNKNOWN'],
    ];
    for (const [error, code] of cases) expect(classifyOpenAiError(error).code).toBe(code);
  });

  it('names OpenAI, never the key, in what the attorney reads', () => {
    const failure = classifyOpenAiError(
      new AuthenticationError(401, coded('invalid_api_key').error, 'sk-secret rejected', headers)
    );
    expect(failure.message).toContain('OpenAI');
    expect(failure.message).not.toContain('sk-secret');
  });
});
