/**
 * "Would you use this? Would $12 a month be fair?" – the two questions an
 * install without a signing service is asked, the answer it remembers, and how
 * that answer reaches Legion: as one piece of feedback, through the same outbox
 * as Send feedback, never by a road of its own.
 */

import { platformWords } from '@shared/platform';
import { ESIGN_ASKED_PRICE_USD } from '@shared/product';
import { ESIGN_INTEREST_TOPIC } from '@shared/options-feedback';
import type { FeedbackDraft, FeedbackSendResult } from '@shared/options-feedback';
import { captureContext, isHandedOver } from '@renderer/features/feedback';
import { describeError } from '@renderer/lib/describe-error';
import { persistedSetting, storedFields } from '@renderer/lib/persisted-settings';

export const PRICE_CHOICES = [
  { id: 'fair', label: 'Yes, that is fair' },
  { id: 'too-much', label: 'Too much' },
  { id: 'more-for-unlimited', label: 'I would pay more for unlimited sends' },
] as const;
export type PriceChoice = (typeof PRICE_CHOICES)[number]['id'];

export const USE_QUESTION = 'Would you use this?';
export const priceQuestion = (dollars: number = ESIGN_ASKED_PRICE_USD): string =>
  `Would $${dollars} a month be fair?`;

/** A whole answer. The price is asked only of someone who would use it. */
export type Interest = { use: 'no' } | { use: 'yes'; price: PriceChoice };

/** The stored answer, or null when there is none that is whole: then the questions are asked. */
function parseInterest(raw: unknown): Interest | null {
  const { use, price } = storedFields(raw);
  if (use === 'no') return { use };
  const chosen = PRICE_CHOICES.find((choice) => choice.id === price);
  return use === 'yes' && chosen !== undefined ? { use, price: chosen.id } : null;
}

export const interestSetting = persistedSetting('esign-interest', 1, parseInterest);

/** The answer as it is sent: the questions as they were put, and nothing else. */
export function interestWords(answer: Interest): string {
  if (answer.use === 'no') return `${USE_QUESTION} No.`;
  const price = PRICE_CHOICES.find((choice) => choice.id === answer.price)?.label ?? '';
  return `${USE_QUESTION} Yes. ${priceQuestion()} ${price}.`;
}

export function interestDraft(answer: Interest): FeedbackDraft {
  return {
    rating: null,
    topic: ESIGN_INTEREST_TOPIC.id,
    words: interestWords(answer),
    contactEmail: null,
  };
}

/** Said beside the questions, before any click, because one click answers. */
export function whereItGoes(isAddressSet: boolean): string {
  const road = isAddressSet
    ? 'is sent to Legion as feedback'
    : `is saved with your feedback on ${platformWords().thisComputer} and sent to Legion once a later version can`;
  return `Your answer ${road}, with the same few facts about the program as any feedback and nothing from your documents.`;
}

/** What became of the answer, said under the thank-you. */
export function whereItWent(result: FeedbackSendResult): string {
  if (result.kind === 'sent') return `Sent to Legion as feedback #${result.number}.`;
  if (result.kind === 'waiting') {
    const when = result.why === 'no-endpoint' ? 'once a later version can' : 'when it can go';
    return `Saved with your feedback on ${platformWords().thisComputer}. It will be sent to Legion ${when}.`;
  }
  return `Your answer was not sent. ${result.message}`;
}

/**
 * Hands the answer to the feedback outbox and, only once it is there, remembers
 * it, so a failure asks again rather than losing the answer.
 */
export async function giveInterest(answer: Interest): Promise<FeedbackSendResult> {
  let result: FeedbackSendResult;
  try {
    result = await window.librarius.feedback.send(interestDraft(answer), captureContext());
  } catch (error) {
    return { kind: 'not-saved', message: describeError(error) };
  }
  if (isHandedOver(result)) interestSetting.write(answer);
  return result;
}
