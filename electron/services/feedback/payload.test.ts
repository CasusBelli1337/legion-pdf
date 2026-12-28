import { describe, expect, it } from 'vitest';
import type { FeedbackContext, FeedbackDraft } from '@shared/options-feedback';
import { buildFeedbackPayload, describeOs } from './payload';
import type { PayloadFacts } from './payload';

const FACTS: PayloadFacts = {
  id: '3f0c8a52-6f0e-4d5b-9c53-0a1b2c3d4e5f',
  installId: '0123456789abcdef0123456789abcdef',
  appVersion: '0.8.0',
  os: 'Windows 10.0.26100 (x64)',
  now: new Date('2026-12-14T18:30:00.000Z'),
};
const DRAFT: FeedbackDraft = {
  rating: 4,
  topic: 'redaction',
  words: 'The redaction check is reassuring.',
  contactEmail: null,
};
const CONTEXT: FeedbackContext = {
  windowWidth: 1440,
  windowHeight: 900,
  theme: 'light',
  tool: 'redact',
  panel: 'pages',
};

function built(draft: Partial<FeedbackDraft> = {}, context: Partial<FeedbackContext> = {}) {
  return buildFeedbackPayload({ ...DRAFT, ...draft }, { ...CONTEXT, ...context }, FACTS);
}

function payloadOf(result: ReturnType<typeof built>) {
  if (!result.ok) throw new Error(result.message);
  return result.payload;
}

describe('the feedback payload', () => {
  // The drift guard for the privacy promise: a new field fails here until it is
  // added on purpose (and to docs/references/feedback.md and the endpoint).
  it('carries exactly the fields the panel promises, and no others', () => {
    expect(Object.keys(payloadOf(built())).sort()).toEqual(
      [
        'app',
        'email',
        'id',
        'install',
        'os',
        'panel',
        'product',
        'rating',
        'theme',
        'tool',
        'topic',
        'v',
        'window',
        'words',
        'written',
      ].sort()
    );
  });

  it('is filled from the draft, the window and the main process alone', () => {
    expect(payloadOf(built())).toEqual({
      v: 1,
      product: 'legion-pdf',
      id: FACTS.id,
      install: FACTS.installId,
      written: '2026-12-14T18:30:00.000Z',
      rating: 4,
      topic: 'redaction',
      words: 'The redaction check is reassuring.',
      email: null,
      app: '0.8.0',
      os: 'Windows 10.0.26100 (x64)',
      window: '1440x900',
      theme: 'light',
      tool: 'redact',
      panel: 'pages',
    });
  });

  it('drops anything in tool or panel that is not one of the known ids', () => {
    // A renderer bug that put a file name here must not be able to send it.
    const payload = payloadOf(
      built({}, { tool: 'C:\\Matters\\Ashford v. Calloway\\Exhibit 4.pdf', panel: 'ASH000123' })
    );
    expect(payload.tool).toBeNull();
    expect(payload.panel).toBeNull();
    expect(JSON.stringify(payload)).not.toContain('Ashford');
    expect(JSON.stringify(payload)).not.toContain('ASH000123');
  });

  it('carries the e-signatures answer in the same fields as any other piece', () => {
    const words = 'Would you use this? No.';
    const payload = payloadOf(built({ rating: null, topic: 'esign-interest', words }));
    expect(payload).toMatchObject({ topic: 'esign-interest', words, rating: null, email: null });
    expect(Object.keys(payload).sort()).toEqual(Object.keys(payloadOf(built())).sort());
  });

  it('drops a topic or rating that is not on the list and clamps the window', () => {
    const payload = payloadOf(
      built(
        { topic: 'sales' as never, rating: 9 as never },
        { windowWidth: Number.NaN, windowHeight: 9e9, theme: 'sepia' as never }
      )
    );
    expect(payload.topic).toBeNull();
    expect(payload.rating).toBeNull();
    expect(payload.window).toBe('0x20000');
    expect(payload.theme).toBe('light');
  });

  it('sends an email address only when one was given, and refuses a broken one', () => {
    expect(payloadOf(built()).email).toBeNull();
    expect(payloadOf(built({ contactEmail: ' daniel@example.com ' })).email).toBe(
      'daniel@example.com'
    );
    const broken = built({ contactEmail: 'daniel@' });
    expect(broken.ok).toBe(false);
  });

  it('needs a face or some words', () => {
    expect(built({ rating: null, words: ' \u200B ' })).toEqual({
      ok: false,
      message: 'Pick a face or type a few words first.',
    });
    expect(built({ rating: 2, words: '' }).ok).toBe(true);
    expect(built({ rating: null, words: 'Just words.' }).ok).toBe(true);
  });

  it('refuses more than 1,000 characters instead of cutting them', () => {
    expect(built({ words: 'x'.repeat(1000) }).ok).toBe(true);
    const tooLong = built({ words: 'x'.repeat(1001) });
    expect(tooLong).toEqual({
      ok: false,
      message: 'Feedback is at most 1,000 characters. Shorten it and send again.',
    });
  });

  it('cleans the words the way the server will', () => {
    expect(payloadOf(built({ words: 'one\u202E\r\ntwo\u0007' })).words).toBe('one\ntwo');
  });
});

describe('describeOs', () => {
  it('names the system and its version, never the computer', () => {
    expect(describeOs('win32', '10.0.26100', 'x64')).toBe('Windows 10.0.26100 (x64)');
    expect(describeOs('linux', '7.0.0-44-generic', 'x64')).toBe('Linux 7.0.0-44-generic (x64)');
  });
});
