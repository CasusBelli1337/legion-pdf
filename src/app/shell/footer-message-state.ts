/** Which footer message is open in full – the rule behind `footer-message.tsx`. */

export type MessageTone = 'notice' | 'error';

export interface ShownMessage {
  text: string;
  tone: MessageTone;
}

/**
 * What the strip shows: the message the attorney opened, only while that
 * message is still the footer's – a newer receipt closes the old strip.
 */
export function shownMessage(
  open: string | null,
  notice: string | null,
  error: string | null
): ShownMessage | null {
  if (open === null) return null;
  if (open === error) return { text: open, tone: 'error' };
  return open === notice ? { text: open, tone: 'notice' } : null;
}
