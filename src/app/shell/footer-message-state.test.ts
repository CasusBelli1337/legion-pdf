import { describe, expect, it } from 'vitest';
import { shownMessage } from './footer-message-state';

const LONG =
  'Stamped ASHFORD000001 to ASHFORD004000 on 4,000 pages, bottom right, and saved a copy ' +
  'next to the original so the unstamped file is kept as it was.';

describe('the full-message strip above the footer', () => {
  it('shows the receipt the attorney opened, in its tone', () => {
    expect(shownMessage(LONG, LONG, null)).toEqual({ text: LONG, tone: 'notice' });
    expect(shownMessage('Could not save.', null, 'Could not save.')).toEqual({
      text: 'Could not save.',
      tone: 'error',
    });
  });

  it('closes by itself when a newer message replaces the one that was open', () => {
    expect(shownMessage(LONG, 'Rotated page 2.', null)).toBeNull();
  });

  it('shows nothing until a message is opened', () => {
    expect(shownMessage(null, LONG, null)).toBeNull();
  });
});
