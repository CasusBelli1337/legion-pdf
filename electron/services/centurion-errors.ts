/**
 * Centurion's failures, in plain English. Every provider classifies what went
 * wrong into one of these codes; the sentence names the provider the attorney
 * chose, because "check your key" is only useful when it says whose.
 */

import type { CenturionErrorCode } from '@shared/types';
import { PRODUCT_NAME } from '@shared/product';

/** Opus 5.6 and Fable 5.2 refuse an account that keeps nothing; this is the way out. */
const ZDR_HINT = ' On an account with zero data retention, pick Claude Opus 5.5.';

/** One sentence per failure, written for an attorney, not a developer. */
export const CENTURION_MESSAGES: Record<CenturionErrorCode, (provider: string) => string> = {
  NO_KEY: () => 'No API key yet. Add a key in the Centurion panel to start asking questions.',
  BAD_KEY: (provider) =>
    `${provider} rejected that API key. Check it in Centurion's settings, then try again.`,
  NO_CREDIT: (provider) =>
    `This ${provider} account has no credit left for API use. Add credit on ${provider}'s billing page, then ask again.`,
  RATE_LIMIT: (provider) =>
    `${provider} is throttling this key right now. Wait about a minute and ask again.`,
  NETWORK: (provider) =>
    `Could not reach ${provider}. Check this computer's internet connection and try again.`,
  CONTEXT_TOO_LONG: () =>
    'This document is too large to send in one go. Switch the context to a page range and ask about that instead.',
  BUSY: (provider) => `${provider} is busy at the moment. Try the same question again in a minute.`,
  CLIPPED: () =>
    'The answer was cut off twice, even with extra room. Nothing is shown, because a half answer is worse than none. Ask a narrower question, or narrow the context to a page range.',
  DECLINED: () =>
    'The model declined to answer this one. Rephrase the question, or pick another model in Centurion and try again.',
  MODEL_UNAVAILABLE: (provider) =>
    `This ${provider} account cannot use the model you picked. Pick another model in Centurion and ask again.${
      provider === 'Anthropic' ? ZDR_HINT : ''
    }`,
  CANCELED: () => 'That question was stopped before Centurion finished answering.',
  BAD_REQUEST: () =>
    'Centurion could not send that request. Start a new conversation and try again.',
  UNKNOWN: () =>
    `Centurion hit an unexpected problem. Try again; if it repeats, restart ${PRODUCT_NAME}.`,
};

export class CenturionError extends Error {
  constructor(
    readonly code: CenturionErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'CenturionError';
  }
}

/** A provider's own way of making a failure: the code, in that provider's name. */
export type FailureMaker = (code: CenturionErrorCode) => CenturionError;

export function failuresFor(providerName: string): FailureMaker {
  return (code) => new CenturionError(code, CENTURION_MESSAGES[code](providerName));
}

/** For a failure that happens before any provider is in play. */
export const plainFailure: FailureMaker = failuresFor('The AI service');
