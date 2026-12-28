/**
 * "Send feedback", main-process half. Electron-free so it is tested whole
 * against a local stub server (service.integration.test.ts).
 *
 * The rules (docs/references/feedback.md):
 *  - Nothing is sent unless the attorney pressed Send for that piece, or clicked
 *    an answer on the Request e-signatures notice (which says so). With an
 *    empty outbox this service makes no network call at all, ever.
 *  - A piece is written to the outbox first and leaves only on "stored".
 *  - A piece that could not go is tried again when the app next starts and on
 *    a timer that backs off (1 minute, doubling, at most 30).
 */

import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { platformWords } from '@shared/platform';
import type {
  FeedbackContext,
  FeedbackDraft,
  FeedbackPayload,
  FeedbackPreview,
  FeedbackSendResult,
  FeedbackStatus,
} from '@shared/options-feedback';
import { readOrCreateInstallId } from './install-id';
import { FeedbackOutbox, OutboxFullError } from './outbox';
import { buildFeedbackPayload } from './payload';
import { sendPiece } from './sender';
import type { FetchLike, SendOutcome } from './sender';

export type Cancel = () => void;

export interface FeedbackServiceOptions {
  /** `<userData>/feedback`: the outbox and the install id live here. */
  dir: string;
  /** Empty: no endpoint is set, pieces wait. */
  endpoint: string;
  appVersion: string;
  os: string;
  fetch: FetchLike;
  now?: () => Date;
  timeoutMs?: number;
  /** Injected so a test can run the retry by hand. */
  schedule?: (work: () => void, delayMs: number) => Cancel;
}

export const RETRY_FIRST_MS = 60_000;
export const RETRY_MAX_MS = 30 * 60_000;

export function retryDelayMs(failures: number): number {
  return Math.min(RETRY_FIRST_MS * 2 ** Math.max(failures - 1, 0), RETRY_MAX_MS);
}

function timerSchedule(work: () => void, delayMs: number): Cancel {
  const timer = setTimeout(work, delayMs);
  // A waiting piece must never keep the app from quitting.
  timer.unref();
  return () => clearTimeout(timer);
}

export class FeedbackService {
  private readonly options: FeedbackServiceOptions;
  private readonly outbox: FeedbackOutbox;
  private readonly now: () => Date;
  /** Sends run one after another, so a piece is never posted by two callers at once. */
  private chain: Promise<unknown> = Promise.resolve();
  private cancelRetry: Cancel | null = null;
  private failures = 0;
  /** What became of saved pieces in this run: the attorney was not watching, so the panel says it. */
  private readonly sentLater: number[] = [];
  private refusedLater = 0;

  constructor(options: FeedbackServiceOptions) {
    this.options = options;
    this.now = options.now ?? (() => new Date());
    this.outbox = new FeedbackOutbox(join(options.dir, 'outbox.json'), this.now);
  }

  /** Sends what an earlier run left waiting. Does nothing when nothing waits. */
  start(): void {
    void this.flush();
  }

  stop(): void {
    this.cancelRetry?.();
    this.cancelRetry = null;
  }

  /** Exactly what Send would post for this draft, or why it cannot be sent. */
  async preview(draft: FeedbackDraft, context: FeedbackContext): Promise<FeedbackPreview> {
    return buildFeedbackPayload(draft, context, {
      id: randomUUID(),
      installId: await readOrCreateInstallId(join(this.options.dir, 'install-id')),
      appVersion: this.options.appVersion,
      os: this.options.os,
      now: this.now(),
    });
  }

  async status(): Promise<FeedbackStatus> {
    const waiting = await this.outbox.waiting();
    return {
      waiting: waiting.length,
      endpointSet: this.options.endpoint !== '',
      sentLater: [...this.sentLater],
      refusedLater: this.refusedLater,
      problem: this.outbox.problem,
    };
  }

  send(draft: FeedbackDraft, context: FeedbackContext): Promise<FeedbackSendResult> {
    return this.inTurn(async () => {
      const built = await this.preview(draft, context);
      if (!built.ok) return { kind: 'not-saved', message: built.message };
      try {
        await this.outbox.add(built.payload);
      } catch (error) {
        return { kind: 'not-saved', message: notSavedWords(error) };
      }
      const result = await this.deliverNew(built.payload);
      // The road is open: take the older pieces along.
      if (result.kind === 'sent') void this.flush();
      return result;
    });
  }

  /** One round over the waiting pieces, oldest first; stops at the first that cannot go. */
  flush(): Promise<void> {
    return this.inTurn(async () => {
      if (this.options.endpoint === '') return;
      for (const piece of await this.outbox.waiting()) {
        const outcome = await this.deliver(piece.payload);
        if (outcome.kind === 'limit' || outcome.kind === 'retry') return;
        if (outcome.kind === 'stored') this.sentLater.push(outcome.number);
        else this.refusedLater += 1;
      }
    });
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const step = this.chain.then(work);
    this.chain = step.catch(() => undefined);
    return step;
  }

  private async deliverNew(payload: FeedbackPayload): Promise<FeedbackSendResult> {
    const waiting = async (): Promise<number> => (await this.outbox.waiting()).length;
    if (this.options.endpoint === '') {
      return { kind: 'waiting', why: 'no-endpoint', waiting: await waiting() };
    }
    const outcome = await this.deliver(payload);
    if (outcome.kind === 'stored') return { kind: 'sent', number: outcome.number };
    if (outcome.kind === 'refused') return { kind: 'refused', message: outcome.message };
    const why = outcome.kind === 'limit' ? 'limit' : 'offline';
    return { kind: 'waiting', why, waiting: await waiting() };
  }

  /** Posts one piece and files the answer: gone, kept aside, or still waiting with a retry set. */
  private async deliver(payload: FeedbackPayload): Promise<SendOutcome> {
    const outcome = await sendPiece(
      this.options.endpoint,
      payload,
      this.options.fetch,
      this.options.timeoutMs
    );
    if (outcome.kind === 'stored') {
      await this.outbox.remove(payload.id);
      this.failures = 0;
    } else if (outcome.kind === 'refused') {
      await this.outbox.setAside(payload.id, outcome.message);
    } else {
      await this.outbox.countTry(payload.id);
      this.failures += 1;
      this.retryIn(
        outcome.kind === 'limit' ? outcome.retryAfterSeconds * 1000 : retryDelayMs(this.failures)
      );
    }
    return outcome;
  }

  private retryIn(delayMs: number): void {
    this.cancelRetry?.();
    const schedule = this.options.schedule ?? timerSchedule;
    this.cancelRetry = schedule(() => {
      this.cancelRetry = null;
      void this.flush();
    }, delayMs);
  }
}

function notSavedWords(error: unknown): string {
  if (error instanceof OutboxFullError) return error.message;
  const why = error instanceof Error ? error.message : String(error);
  return `Your feedback could not be saved on ${platformWords().thisComputer} (${why}), so it was not sent. Your words are still here.`;
}
