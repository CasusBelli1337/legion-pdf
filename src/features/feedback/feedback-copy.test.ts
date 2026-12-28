import { describe, expect, it, vi } from 'vitest';
import type { FeedbackStatus } from '@shared/options-feedback';
import {
  counterText,
  isHandedOver,
  laterLines,
  resultLine,
  waitingLine,
  whatIsSent,
} from './feedback-copy';
import { canSend, draftOf, useFeedbackStore } from './feedback-store';

const STATUS: FeedbackStatus = {
  waiting: 0,
  endpointSet: true,
  sentLater: [],
  refusedLater: 0,
  problem: null,
};

describe('what the panel says', () => {
  it('names everything that is sent, and the email only when one will be', () => {
    const plain = whatIsSent(false);
    for (const part of [
      'version',
      'operating system',
      'window size',
      'theme',
      'tool',
      'random id',
    ]) {
      expect(plain).toContain(part);
    }
    expect(plain).toContain('Nothing from your documents is ever sent');
    expect(plain).not.toContain('email');
    expect(whatIsSent(true)).toContain('the email address you typed');
  });

  it('never uses an em dash', () => {
    const lines = [
      whatIsSent(true),
      resultLine({ kind: 'sent', number: 344 }).text,
      resultLine({ kind: 'waiting', why: 'offline', waiting: 1 }).text,
      resultLine({ kind: 'waiting', why: 'no-endpoint', waiting: 1 }).text,
      resultLine({ kind: 'waiting', why: 'limit', waiting: 1 }).text,
    ];
    for (const line of lines) expect(line).not.toContain(String.fromCodePoint(0x2014));
  });

  it('gives the number when the server stored it', () => {
    expect(resultLine({ kind: 'sent', number: 344 })).toEqual({
      tone: 'good',
      text: 'Thanks – sent as feedback #344.',
    });
  });

  it('says plainly when the piece is saved and not sent yet', () => {
    expect(resultLine({ kind: 'waiting', why: 'offline', waiting: 1 }).text).toBe(
      'Saved – it will be sent when you are next online, and gets its number then.'
    );
    expect(resultLine({ kind: 'waiting', why: 'no-endpoint', waiting: 1 }).text).toContain(
      'has no feedback address yet'
    );
    expect(resultLine({ kind: 'waiting', why: 'limit', waiting: 1 }).tone).toBe('saved');
  });

  it('keeps the words on the panel only when the piece was not taken', () => {
    expect(isHandedOver({ kind: 'sent', number: 1 })).toBe(true);
    expect(isHandedOver({ kind: 'waiting', why: 'offline', waiting: 1 })).toBe(true);
    expect(isHandedOver({ kind: 'refused', message: 'No.' })).toBe(false);
    expect(isHandedOver({ kind: 'not-saved', message: 'Full.' })).toBe(false);
    expect(resultLine({ kind: 'refused', message: 'Too long.' })).toEqual({
      tone: 'problem',
      text: 'Not sent: Too long.',
    });
  });

  it('counts with a thousands separator', () => {
    expect(counterText(0)).toBe('0 / 1,000');
    expect(counterText(1000)).toBe('1,000 / 1,000');
  });

  it('mentions earlier pieces only when some wait', () => {
    expect(waitingLine(null)).toBeNull();
    expect(waitingLine(STATUS)).toBeNull();
    expect(waitingLine({ ...STATUS, waiting: 1 })).toBe(
      '1 piece of feedback is saved on this PC and not sent yet. It goes by itself when you are online.'
    );
    expect(waitingLine({ ...STATUS, waiting: 3, endpointSet: false })).toBe(
      '3 pieces of feedback are saved on this PC and not sent yet. They wait until an update adds a feedback address.'
    );
  });

  it('names the computer it runs on', () => {
    vi.stubGlobal('librarius', { platform: 'darwin' });
    try {
      expect(waitingLine({ ...STATUS, waiting: 1 })).toContain('saved on this Mac and not sent');
      expect(resultLine({ kind: 'waiting', why: 'no-endpoint', waiting: 1 }).text).toMatch(
        /^Saved on this Mac\./
      );
      expect(laterLines({ ...STATUS, refusedLater: 2 })[0]).toContain('They stay on this Mac');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('says what became of pieces that were saved first', () => {
    expect(laterLines(null)).toEqual([]);
    expect(laterLines(STATUS)).toEqual([]);
    expect(laterLines({ ...STATUS, sentLater: [4] })).toEqual([
      'Thanks – feedback saved earlier has now been sent as #4.',
    ]);
    expect(laterLines({ ...STATUS, sentLater: [4, 5, 7], refusedLater: 1 })).toEqual([
      'Thanks – feedback saved earlier has now been sent as #4, #5, and #7.',
      'The feedback service would not take 1 piece of feedback saved earlier. It stays on this PC and will not be sent again.',
    ]);
  });
});

describe('the draft', () => {
  const reset = (): void =>
    useFeedbackStore.setState({
      rating: null,
      topic: null,
      words: '',
      wasCut: false,
      wantsContact: false,
      email: '',
      isSending: false,
    });

  it('needs a face or words before Send lights up', () => {
    reset();
    expect(canSend(useFeedbackStore.getState())).toBe(false);
    useFeedbackStore.getState().setWords('   ');
    expect(canSend(useFeedbackStore.getState())).toBe(false);
    useFeedbackStore.getState().setRating(2);
    expect(canSend(useFeedbackStore.getState())).toBe(true);
    useFeedbackStore.getState().setSending(true);
    expect(canSend(useFeedbackStore.getState())).toBe(false);
  });

  it('takes a choice back on a second press', () => {
    reset();
    const store = useFeedbackStore.getState();
    store.setRating(5);
    store.setRating(5);
    store.setTopic('ocr');
    store.setTopic('ocr');
    expect(useFeedbackStore.getState().rating).toBeNull();
    expect(useFeedbackStore.getState().topic).toBeNull();
  });

  it('cuts a long paste at 1,000 characters and says so', () => {
    reset();
    useFeedbackStore.getState().setWords('x'.repeat(1500));
    expect(useFeedbackStore.getState().words).toHaveLength(1000);
    expect(useFeedbackStore.getState().wasCut).toBe(true);
    useFeedbackStore.getState().setWords('short');
    expect(useFeedbackStore.getState().wasCut).toBe(false);
  });

  it('carries the email address only while the box is ticked', () => {
    reset();
    const store = useFeedbackStore.getState();
    store.setEmail('daniel@example.com');
    expect(draftOf(useFeedbackStore.getState()).contactEmail).toBeNull();
    store.setContact(true);
    expect(draftOf(useFeedbackStore.getState()).contactEmail).toBe('daniel@example.com');
    store.setContact(false);
    expect(draftOf(useFeedbackStore.getState()).contactEmail).toBeNull();
  });

  it('keeps the contact choice when the sent words are cleared', () => {
    reset();
    const store = useFeedbackStore.getState();
    store.setContact(true);
    store.setEmail('daniel@example.com');
    store.setWords('Sent.');
    store.clearDraft();
    expect(useFeedbackStore.getState().words).toBe('');
    expect(useFeedbackStore.getState().email).toBe('daniel@example.com');
  });

  it('puts the last receipt away when the next piece is started, but keeps a refusal', () => {
    reset();
    useFeedbackStore.getState().setResult({ kind: 'sent', number: 344 });
    useFeedbackStore.getState().clearDraft();
    expect(useFeedbackStore.getState().result).toEqual({ kind: 'sent', number: 344 });
    useFeedbackStore.getState().setWords('Another thing.');
    expect(useFeedbackStore.getState().result).toBeNull();
    useFeedbackStore.getState().setResult({ kind: 'refused', message: 'Too long.' });
    useFeedbackStore.getState().setRating(2);
    expect(useFeedbackStore.getState().result).toEqual({ kind: 'refused', message: 'Too long.' });
  });
});
