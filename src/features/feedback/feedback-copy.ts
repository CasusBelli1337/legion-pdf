/**
 * Every sentence the feedback panel says, as pure functions, so the wording is
 * tested and the panel only lays it out.
 */

import { platformWords } from '@shared/platform';
import { PRODUCT_NAME } from '@shared/product';
import { FEEDBACK_WORDS_MAX } from '@shared/options-feedback';
import type { FeedbackSendResult, FeedbackStatus } from '@shared/options-feedback';

const WHOLE = new Intl.NumberFormat('en-US');

/** The one plain sentence under the form. The disclosure below it shows the proof. */
export function whatIsSent(withEmail: boolean): string {
  const contact = withEmail ? ', and the email address you typed' : '';
  return (
    `Sent with your rating, topic and words: the ${PRODUCT_NAME} version, your operating system version, ` +
    `the window size, the theme, which tool was open, a random id for this install${contact}. ` +
    'Nothing from your documents is ever sent – no file names, no text, no page content.'
  );
}

export const SENT_ONLY_ON_SEND = 'Nothing is sent until you press Send.';

export function counterText(count: number): string {
  return `${WHOLE.format(count)} / ${WHOLE.format(FEEDBACK_WORDS_MAX)}`;
}

export const CUT_LINE = `Your text was cut at ${WHOLE.format(FEEDBACK_WORDS_MAX)} characters.`;

export type ResultTone = 'good' | 'saved' | 'problem';

export interface ResultLine {
  tone: ResultTone;
  text: string;
}

const waitingWords = () => ({
  offline: 'Saved – it will be sent when you are next online, and gets its number then.',
  'no-endpoint': `Saved on ${platformWords().thisComputer}. This copy of ${PRODUCT_NAME} has no feedback address yet, so it waits here until an update adds one.`,
  limit:
    'Saved – that is a lot of feedback in a short time, so it will be sent a little later. Thank you.',
});

export function resultLine(result: FeedbackSendResult): ResultLine {
  switch (result.kind) {
    case 'sent':
      return { tone: 'good', text: `Thanks – sent as feedback #${result.number}.` };
    case 'waiting':
      return { tone: 'saved', text: waitingWords()[result.why] };
    case 'refused':
      return { tone: 'problem', text: `Not sent: ${result.message}` };
    case 'not-saved':
      return { tone: 'problem', text: result.message };
  }
}

/** True when the form should empty itself: the piece is out of the attorney's hands. */
export function isHandedOver(result: FeedbackSendResult): boolean {
  return result.kind === 'sent' || result.kind === 'waiting';
}

const LIST = new Intl.ListFormat('en-US', { type: 'conjunction' });

/** What became of pieces that were saved first and went later, since the program started. */
export function laterLines(status: FeedbackStatus | null): string[] {
  if (status === null) return [];
  const { sentLater, refusedLater } = status;
  const lines: string[] = [];
  if (sentLater.length > 0) {
    const numbers = LIST.format(sentLater.map((number) => `#${number}`));
    lines.push(`Thanks – feedback saved earlier has now been sent as ${numbers}.`);
  }
  if (refusedLater > 0) {
    const pieces = refusedLater === 1 ? '1 piece' : `${refusedLater} pieces`;
    const kept = refusedLater === 1 ? 'It stays' : 'They stay';
    lines.push(
      `The feedback service would not take ${pieces} of feedback saved earlier. ${kept} on ${platformWords().thisComputer} and will not be sent again.`
    );
  }
  return lines;
}

/** Earlier pieces still on this computer, said plainly; null when there are none. */
export function waitingLine(status: FeedbackStatus | null): string | null {
  if (status === null || status.waiting === 0) return null;
  const one = status.waiting === 1;
  const pieces = one ? '1 piece of feedback is' : `${status.waiting} pieces of feedback are`;
  const online = one ? 'It goes by itself' : 'They go by themselves';
  const held = one ? 'It waits' : 'They wait';
  const when = status.endpointSet
    ? `${online} when you are online.`
    : `${held} until an update adds a feedback address.`;
  return `${pieces} saved on ${platformWords().thisComputer} and not sent yet. ${when}`;
}
