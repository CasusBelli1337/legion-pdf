// #seam:feedback-payload
/**
 * Builds the one thing that is ever sent: a `FeedbackPayload`. Pure. The
 * renderer hands over what was typed and what the window looked like; every
 * value is checked here, in the main process, against a closed list or a strict
 * shape, so nothing from a document can ride along even if the renderer is
 * wrong. The same function makes the panel's "see exactly what is sent".
 */

import { FEEDBACK_PRODUCT_ID } from '@shared/product';
import {
  FEEDBACK_EMAIL_MAX,
  FEEDBACK_PANEL_IDS,
  FEEDBACK_RATINGS,
  FEEDBACK_TOOL_IDS,
  FEEDBACK_TOPIC_IDS,
  FEEDBACK_WORDS_MAX,
  cleanFeedbackText,
  countCharacters,
} from '@shared/options-feedback';
import type {
  FeedbackContext,
  FeedbackDraft,
  FeedbackPayload,
  FeedbackPreview,
} from '@shared/options-feedback';

/** What the main process knows by itself. */
export interface PayloadFacts {
  id: string;
  installId: string;
  appVersion: string;
  /** For example "Windows 10.0.26100 (x64)". Never the computer or user name. */
  os: string;
  now: Date;
}

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;
const WINDOW_MAX = 20_000;

function oneOf<T extends string | number>(list: readonly T[], value: unknown): T | null {
  return list.find((allowed) => allowed === value) ?? null;
}

function windowSide(value: unknown): number {
  const side = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0;
  return Math.min(Math.max(side, 0), WINDOW_MAX);
}

type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

function checkedEmail(given: unknown): Checked<string | null> {
  if (given === null || given === undefined) return { ok: true, value: null };
  const email = typeof given === 'string' ? given.trim() : '';
  if (email.length > FEEDBACK_EMAIL_MAX || !EMAIL.test(email)) {
    return {
      ok: false,
      message:
        'That email address does not look complete. Fix it, or uncheck the box to send without one.',
    };
  }
  return { ok: true, value: email };
}

function checkedWords(given: unknown): Checked<string> {
  const words = cleanFeedbackText(typeof given === 'string' ? given : '');
  if (countCharacters(words) > FEEDBACK_WORDS_MAX) {
    return {
      ok: false,
      message: `Feedback is at most ${FEEDBACK_WORDS_MAX.toLocaleString('en-US')} characters. Shorten it and send again.`,
    };
  }
  return { ok: true, value: words };
}

export function buildFeedbackPayload(
  draft: FeedbackDraft,
  context: FeedbackContext,
  facts: PayloadFacts
): FeedbackPreview {
  const words = checkedWords(draft.words);
  if (!words.ok) return words;
  const email = checkedEmail(draft.contactEmail);
  if (!email.ok) return email;
  const rating = oneOf(
    FEEDBACK_RATINGS.map((entry) => entry.value),
    draft.rating
  );
  if (rating === null && words.value === '') {
    return { ok: false, message: 'Pick a face or type a few words first.' };
  }
  const payload: FeedbackPayload = {
    v: 1,
    product: FEEDBACK_PRODUCT_ID,
    id: facts.id,
    install: facts.installId,
    written: facts.now.toISOString(),
    rating,
    topic: oneOf(FEEDBACK_TOPIC_IDS, draft.topic),
    words: words.value,
    email: email.value,
    app: facts.appVersion,
    os: facts.os,
    window: `${windowSide(context.windowWidth)}x${windowSide(context.windowHeight)}`,
    theme: context.theme === 'dark' ? 'dark' : 'light',
    tool: oneOf(FEEDBACK_TOOL_IDS, context.tool),
    panel: oneOf(FEEDBACK_PANEL_IDS, context.panel),
  };
  return { ok: true, payload };
}

const OS_NAMES: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };

/** "Windows 10.0.26100 (x64)": the system and its version, nothing that names the PC. */
export function describeOs(platform: string, release: string, arch: string): string {
  return `${OS_NAMES[platform] ?? platform} ${release} (${arch})`.slice(0, 80);
}
