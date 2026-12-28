// #seam:feedback-payload
/**
 * One POST of one piece, and what the answer means. The endpoint's contract
 * (docs/references/feedback.md):
 *
 *   200 {"ok":true,"number":344}                      stored (a resend of the same id gets the same number)
 *   429 {"ok":false,"retryAfterSeconds":1380,...}     over a limit – try again later
 *   400/413/422 {"ok":false,"message":"..."}          refused for good – never send this piece again
 *   anything else, no answer, or an answer that is not that shape: try again later
 *
 * Only a well-formed "stored" removes a piece from the PC, so a broken proxy
 * page or a half answer can never make feedback disappear.
 */

import type { FeedbackPayload } from '@shared/options-feedback';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type SendOutcome =
  | { kind: 'stored'; number: number }
  | { kind: 'refused'; message: string }
  | { kind: 'limit'; retryAfterSeconds: number }
  | { kind: 'retry'; why: string };

export const SEND_TIMEOUT_MS = 15_000;
const REFUSED_FOR_GOOD = new Set([400, 413, 422]);
const DEFAULT_RETRY_SECONDS = 300;
const MESSAGE_MAX = 300;

async function bodyOf(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await response.json();
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function storedNumber(body: Record<string, unknown> | null): number | null {
  const number = body?.['number'];
  return body?.['ok'] === true &&
    typeof number === 'number' &&
    Number.isInteger(number) &&
    number > 0
    ? number
    : null;
}

function retrySeconds(body: Record<string, unknown> | null): number {
  const seconds = body?.['retryAfterSeconds'];
  return typeof seconds === 'number' && seconds > 0 ? Math.ceil(seconds) : DEFAULT_RETRY_SECONDS;
}

function refusalWords(body: Record<string, unknown> | null): string {
  const message = body?.['message'];
  return typeof message === 'string' && message.trim() !== ''
    ? message.trim().slice(0, MESSAGE_MAX)
    : 'The feedback server would not take this piece.';
}

function outcomeOf(status: number, body: Record<string, unknown> | null): SendOutcome {
  if (status === 200) {
    const number = storedNumber(body);
    return number === null
      ? { kind: 'retry', why: 'the server answered without a feedback number' }
      : { kind: 'stored', number };
  }
  if (status === 429) return { kind: 'limit', retryAfterSeconds: retrySeconds(body) };
  // A refusal is only believed from the endpoint itself ({"ok":false}), not from
  // a proxy's or a captive portal's own error page.
  if (REFUSED_FOR_GOOD.has(status) && body?.['ok'] === false) {
    return { kind: 'refused', message: refusalWords(body) };
  }
  return { kind: 'retry', why: `the server answered ${status}` };
}

export async function sendPiece(
  endpoint: string,
  payload: FeedbackPayload,
  fetchLike: FetchLike,
  timeoutMs: number = SEND_TIMEOUT_MS
): Promise<SendOutcome> {
  let response: Response;
  try {
    response = await fetchLike(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
      // No cookies, no referrer: the body is the whole of what is sent.
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    return { kind: 'retry', why: name === 'TimeoutError' ? 'the server took too long' : 'offline' };
  }
  return outcomeOf(response.status, await bodyOf(response));
}
