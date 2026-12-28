import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedbackContext, FeedbackDraft, FeedbackSendResult } from '@shared/options-feedback';
import { ESIGN_ASKED_PRICE_USD } from '@shared/product';
import type { StorageLike } from '@renderer/lib/persisted-settings';

// Settings pick up the storage when the module is read, so it has to be there first.
const kept = vi.hoisted(() => {
  const values = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
  Object.assign(globalThis, { localStorage: storage });
  return values;
});

const { giveInterest, interestSetting, interestWords, whereItGoes, whereItWent } =
  await import('./interest');
const { InterestQuestions, Questions, Thanks } = await import('./interest-questions');

const PRICE = `$${ESIGN_ASKED_PRICE_USD}`;
const sent: Array<{ draft: FeedbackDraft; context: FeedbackContext }> = [];
let answer: () => Promise<FeedbackSendResult>;

beforeEach(() => {
  kept.clear();
  sent.length = 0;
  answer = () => Promise.resolve({ kind: 'waiting', why: 'no-endpoint', waiting: 1 });
  vi.stubGlobal('document', { documentElement: { dataset: { theme: 'light' } } });
  vi.stubGlobal('window', {
    innerWidth: 1440,
    innerHeight: 900,
    librarius: {
      feedback: {
        send: (draft: FeedbackDraft, context: FeedbackContext) => {
          sent.push({ draft, context });
          return answer();
        },
      },
    },
  });
});

const asked = (): string => renderToStaticMarkup(createElement(InterestQuestions));

describe('the answer about e-signatures', () => {
  it('goes to feedback under its own topic, with the two answers and nothing else', async () => {
    await giveInterest({ use: 'yes', price: 'too-much' });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.draft).toEqual({
      rating: null,
      topic: 'esign-interest',
      words: `Would you use this? Yes. Would ${PRICE} a month be fair? Too much.`,
      contactEmail: null,
    });
    expect(interestWords({ use: 'no' })).toBe('Would you use this? No.');
  });

  it('is asked until it is answered, then never again', async () => {
    expect(asked()).toContain('Would you use this?');
    await giveInterest({ use: 'yes', price: 'fair' });
    expect(interestSetting.read()).toEqual({ use: 'yes', price: 'fair' });
    const html = asked();
    expect(html).toContain('Thank you.');
    expect(html).toContain('Change my answer');
    expect(html).not.toContain('>Too much<');
  });

  it('is not remembered when it could not be saved, so it is not lost quietly', async () => {
    answer = () => Promise.resolve({ kind: 'not-saved', message: 'The disk is full.' });
    const result = await giveInterest({ use: 'no' });
    expect(whereItWent(result)).toBe('Your answer was not sent. The disk is full.');
    answer = () => Promise.reject(new Error('No reply.'));
    expect((await giveInterest({ use: 'no' })).kind).toBe('not-saved');
    expect(interestSetting.read()).toBeNull();
  });

  it('asks again rather than trusting a stored value it does not know', () => {
    for (const stored of ['{"use":"yes"}', '{"use":"maybe"}', '{"use":"yes","price":"9"}', '[]']) {
      kept.set(interestSetting.key, stored);
      expect(interestSetting.read()).toBeNull();
    }
  });
});

describe('what the notice says', () => {
  const nothing = (): void => undefined;
  const questions = (wouldUse: boolean): string =>
    renderToStaticMarkup(
      createElement(Questions, {
        wouldUse,
        isBusy: false,
        onWouldUse: nothing,
        onAnswer: nothing,
      })
    );

  it('asks the price only of someone who would use it', () => {
    expect(questions(false)).not.toContain('a month');
    const html = questions(true);
    expect(html).toContain(`Would ${PRICE} a month be fair?`);
    expect(html).toContain('I would pay more for unlimited sends');
  });

  it('says where the answer goes, truthfully with and without a feedback address', () => {
    expect(whereItGoes(false)).toContain('saved with your feedback on this PC');
    expect(whereItGoes(true)).toContain('sent to Legion as feedback');
    expect(whereItGoes(true)).toContain('nothing from your documents');
  });

  it('gives the feedback number once the answer was sent', () => {
    const html = renderToStaticMarkup(
      createElement(Thanks, {
        answer: { use: 'no' },
        result: { kind: 'sent', number: 344 },
        onChange: nothing,
      })
    );
    expect(html).toContain('Sent to Legion as feedback #344.');
  });
});
