/**
 * The whole main-process half against a real local HTTP server standing in for
 * the endpoint: the outbox on disk, the POST, and every answer the server (or
 * the road to it) can give.
 */

import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FeedbackContext, FeedbackDraft, FeedbackPayload } from '@shared/options-feedback';
import { FeedbackService, retryDelayMs } from './service';

type Mode = 'store' | 'limit' | 'refuse' | 'html' | 'hang' | 'store-then-drop' | 'error';

/** A tiny endpoint: numbers pieces 1, 2, 3 and keeps each id once, like the real one. */
class StubEndpoint {
  mode: Mode = 'store';
  readonly received: FeedbackPayload[] = [];
  readonly stored = new Map<string, number>();
  private server: Server | null = null;
  private port = 0;

  get url(): string {
    return `http://127.0.0.1:${this.port}/api/feedback`;
  }

  async listen(): Promise<void> {
    this.server = createServer((request, response) => void this.answer(request, response));
    await new Promise<void>((done) => this.server?.listen(this.port, '127.0.0.1', done));
    this.port = (this.server.address() as AddressInfo).port;
  }

  async close(): Promise<void> {
    const server = this.server;
    this.server = null;
    server?.closeAllConnections();
    await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  }

  private store(payload: FeedbackPayload): number {
    const number = this.stored.get(payload.id) ?? this.stored.size + 1;
    this.stored.set(payload.id, number);
    return number;
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as FeedbackPayload;
    this.received.push(payload);
    const json = (status: number, body: unknown): void => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    switch (this.mode) {
      case 'store':
        return json(200, { ok: true, number: this.store(payload) });
      case 'store-then-drop':
        // Stored, but the answer never arrives: the PC cannot know.
        this.store(payload);
        return void request.socket.destroy();
      case 'limit':
        return json(429, { ok: false, reason: 'limit', retryAfterSeconds: 1380 });
      case 'refuse':
        return json(422, {
          ok: false,
          reason: 'refused',
          message: 'That topic is not one we know.',
        });
      case 'html':
        response.writeHead(200, { 'Content-Type': 'text/html' });
        return void response.end('<html>Sign in to the hotel wifi</html>');
      case 'error':
        return json(500, { ok: false });
      case 'hang':
        return undefined;
    }
  }
}

const DRAFT: FeedbackDraft = {
  rating: 4,
  topic: 'bates-stamps',
  words: 'Bates numbering was quick.',
  contactEmail: null,
};
const CONTEXT: FeedbackContext = {
  windowWidth: 1440,
  windowHeight: 900,
  theme: 'light',
  tool: 'bates',
  panel: null,
};

let endpoint: StubEndpoint;
let dir: string;
let retries: Array<{ run: () => void; delayMs: number }>;

function service(url: string = endpoint.url, timeoutMs = 2000): FeedbackService {
  return new FeedbackService({
    dir,
    endpoint: url,
    appVersion: '0.8.0',
    os: 'Windows 10.0.26100 (x64)',
    fetch: (target, init) => fetch(target, init),
    timeoutMs,
    schedule: (run, delayMs) => {
      retries.push({ run, delayMs });
      return () => undefined;
    },
  });
}

const words = (text: string): FeedbackDraft => ({ ...DRAFT, words: text });
const outboxFile = (): { waiting: Array<{ payload: FeedbackPayload }>; setAside: unknown[] } =>
  JSON.parse(readFileSync(join(dir, 'outbox.json'), 'utf8'));

beforeEach(async () => {
  endpoint = new StubEndpoint();
  await endpoint.listen();
  dir = mkdtempSync(join(tmpdir(), 'feedback-service-'));
  retries = [];
});

afterEach(() => endpoint.close());

describe('sending feedback', () => {
  it('posts the piece, answers with its number and leaves nothing on the PC', async () => {
    const feedback = service();
    expect(await feedback.send(DRAFT, CONTEXT)).toEqual({ kind: 'sent', number: 1 });
    expect(await feedback.send(words('A second piece.'), CONTEXT)).toEqual({
      kind: 'sent',
      number: 2,
    });
    expect(endpoint.received.map((piece) => piece.words)).toEqual([
      'Bates numbering was quick.',
      'A second piece.',
    ]);
    expect(endpoint.received[0]?.install).toBe(endpoint.received[1]?.install);
    expect(endpoint.received[0]?.id).not.toBe(endpoint.received[1]?.id);
    expect(await feedback.status()).toEqual({
      waiting: 0,
      endpointSet: true,
      sentLater: [],
      refusedLater: 0,
      problem: null,
    });
    expect(retries).toEqual([]);
  });

  it('sends exactly what the preview showed, apart from the new id', async () => {
    const feedback = service();
    const preview = await feedback.preview(DRAFT, CONTEXT);
    await feedback.send(DRAFT, CONTEXT);
    if (!preview.ok) throw new Error(preview.message);
    const { id: _previewId, written: _previewTime, ...shown } = preview.payload;
    const { id: _sentId, written: _sentTime, ...sent } = endpoint.received[0] ?? ({} as never);
    expect(sent).toEqual(shown);
  });

  it('makes no network call when nothing waits, and none without Send', async () => {
    const feedback = service();
    feedback.start();
    await feedback.flush();
    await feedback.preview(DRAFT, CONTEXT);
    await feedback.status();
    expect(endpoint.received).toEqual([]);
  });

  it('does not save or send a draft that cannot be sent', async () => {
    const result = await service().send({ ...DRAFT, rating: null, words: '' }, CONTEXT);
    expect(result).toEqual({
      kind: 'not-saved',
      message: 'Pick a face or type a few words first.',
    });
    expect(endpoint.received).toEqual([]);
  });
});

describe('when the piece cannot go now', () => {
  it('offline: saves it, says so, and sends it later with its number then', async () => {
    const url = endpoint.url;
    await endpoint.close();
    const offline = service(url);
    expect(await offline.send(DRAFT, CONTEXT)).toEqual({
      kind: 'waiting',
      why: 'offline',
      waiting: 1,
    });
    expect(await offline.send(words('Written on a plane.'), CONTEXT)).toEqual({
      kind: 'waiting',
      why: 'offline',
      waiting: 2,
    });
    expect(retries.map((retry) => retry.delayMs)).toEqual([retryDelayMs(1), retryDelayMs(2)]);

    // Back online, and the app is started again: a new service on the same folder.
    await endpoint.listen();
    const online = service(endpoint.url);
    await online.flush();
    expect(endpoint.stored.size).toBe(2);
    expect(endpoint.received.map((piece) => piece.words)).toEqual([
      'Bates numbering was quick.',
      'Written on a plane.',
    ]);
    expect(await online.status()).toMatchObject({ waiting: 0, sentLater: [1, 2] });
  });

  it('an update that adds the address sends what was saved before there was one', async () => {
    const before = service('');
    await before.send(DRAFT, CONTEXT);
    await before.send(words('Saved before there was an address.'), CONTEXT);

    const after = service();
    after.start();
    await after.flush();
    expect(endpoint.received.map((piece) => piece.words)).toEqual([
      'Bates numbering was quick.',
      'Saved before there was an address.',
    ]);
    expect(await after.status()).toMatchObject({ waiting: 0, sentLater: [1, 2], refusedLater: 0 });
  });

  it('a saved piece the server then refuses is kept aside, and the panel can say so', async () => {
    await service('').send(DRAFT, CONTEXT);
    endpoint.mode = 'refuse';
    const after = service();
    await after.flush();
    expect(await after.status()).toMatchObject({ waiting: 0, sentLater: [], refusedLater: 1 });
    expect(outboxFile().setAside).toHaveLength(1);
  });

  it('with no endpoint set: saves it, says so, and never calls anything', async () => {
    const feedback = service('');
    expect(await feedback.send(DRAFT, CONTEXT)).toEqual({
      kind: 'waiting',
      why: 'no-endpoint',
      waiting: 1,
    });
    feedback.start();
    await feedback.flush();
    expect(await feedback.status()).toMatchObject({ waiting: 1, endpointSet: false });
    expect(endpoint.received).toEqual([]);
    expect(retries).toEqual([]);
  });

  it('a resend of a piece the server already stored gets the same number, once', async () => {
    endpoint.mode = 'store-then-drop';
    const feedback = service();
    expect((await feedback.send(DRAFT, CONTEXT)).kind).toBe('waiting');
    expect(endpoint.stored.size).toBe(1);

    endpoint.mode = 'store';
    retries.at(-1)?.run();
    await feedback.flush();
    expect(endpoint.received).toHaveLength(2);
    expect(endpoint.received[1]?.id).toBe(endpoint.received[0]?.id);
    expect(endpoint.stored.size).toBe(1);
    expect((await feedback.status()).waiting).toBe(0);
  });

  it('over the limit: keeps it and waits as long as the server asked', async () => {
    endpoint.mode = 'limit';
    const feedback = service();
    expect(await feedback.send(DRAFT, CONTEXT)).toEqual({
      kind: 'waiting',
      why: 'limit',
      waiting: 1,
    });
    expect(retries.at(-1)?.delayMs).toBe(1_380_000);
    expect(outboxFile().waiting).toHaveLength(1);
  });

  it.each(['html', 'error'] as const)(
    'a %s answer is not "stored": the piece stays',
    async (mode) => {
      endpoint.mode = mode;
      const feedback = service();
      expect(await feedback.send(DRAFT, CONTEXT)).toEqual({
        kind: 'waiting',
        why: 'offline',
        waiting: 1,
      });
      expect(outboxFile().waiting[0]?.payload.words).toBe('Bates numbering was quick.');
    }
  );

  it('a server that never answers is given up on, and the piece stays', async () => {
    endpoint.mode = 'hang';
    const feedback = service(endpoint.url, 150);
    expect(await feedback.send(DRAFT, CONTEXT)).toEqual({
      kind: 'waiting',
      why: 'offline',
      waiting: 1,
    });
    expect(retries).toHaveLength(1);
  });

  it('refused for good: kept aside with the reason and never sent again', async () => {
    endpoint.mode = 'refuse';
    const feedback = service();
    expect(await feedback.send(DRAFT, CONTEXT)).toEqual({
      kind: 'refused',
      message: 'That topic is not one we know.',
    });
    endpoint.mode = 'store';
    await feedback.flush();
    expect(endpoint.received).toHaveLength(1);
    expect(outboxFile().waiting).toEqual([]);
    expect(outboxFile().setAside).toHaveLength(1);
    expect(retries).toEqual([]);
  });

  it('one stuck piece does not hold the next round forever: the timer backs off', () => {
    expect([1, 2, 3, 4, 5, 6, 12].map(retryDelayMs)).toEqual([
      60_000, 120_000, 240_000, 480_000, 960_000, 1_800_000, 1_800_000,
    ]);
  });
});
