// #seam:feedback-payload
/**
 * Feedback: the words and shapes both sides of the IPC bridge agree on, and the
 * ONE list of what a piece of feedback may carry (docs/references/feedback.md).
 *
 * Users are attorneys with privileged documents open. `FeedbackPayload` is the
 * whole of what ever leaves the PC, and nothing in it comes from a document: no
 * file name, path, page text, selection or Bates prefix. A field added here is
 * a field sent to the server – add one only with the owner's yes, and update
 * whatever check the endpoint makes with it.
 */

export const FEEDBACK_RATINGS = [
  { value: 1, label: 'Awful' },
  { value: 2, label: 'Bad' },
  { value: 3, label: 'Okay' },
  { value: 4, label: 'Good' },
  { value: 5, label: 'Great' },
] as const;
export type FeedbackRating = (typeof FEEDBACK_RATINGS)[number]['value'];

export const FEEDBACK_TOPICS = [
  { id: 'bug', label: 'Bug' },
  { id: 'editing-text', label: 'Editing text' },
  { id: 'redaction', label: 'Redaction' },
  { id: 'bates-stamps', label: 'Bates and stamps' },
  { id: 'combine-organize', label: 'Combine and organize' },
  { id: 'ocr', label: 'OCR' },
  { id: 'signing', label: 'Signing' },
  { id: 'looks', label: 'Appearance' },
  { id: 'idea', label: 'Idea' },
  { id: 'other', label: 'Other' },
] as const;

/**
 * The topic of an answer given on the Request e-signatures notice. Not a chip on
 * the feedback panel: only that notice files under it, and an install has one
 * answer, so a changed answer takes the place of one still waiting to be sent.
 */
export const ESIGN_INTEREST_TOPIC = {
  id: 'esign-interest',
  label: 'E-signatures interest',
} as const;

export type FeedbackTopicId =
  (typeof FEEDBACK_TOPICS)[number]['id'] | (typeof ESIGN_INTEREST_TOPIC)['id'];

/** Every topic a piece may carry: the chips, and the e-signatures answer. */
export const FEEDBACK_TOPIC_IDS: readonly FeedbackTopicId[] = [
  ...FEEDBACK_TOPICS.map((topic) => topic.id),
  ESIGN_INTEREST_TOPIC.id,
];

/** Counted as a person sees them (an accented letter or an emoji is one). */
export const FEEDBACK_WORDS_MAX = 1000;
export const FEEDBACK_EMAIL_MAX = 254;

/**
 * The left-pane tools and right-rail panels a piece may name. A closed list on
 * purpose: the renderer's value is checked against it in the main process, so
 * nothing but one of these words can travel in `tool` or `panel`.
 */
export const FEEDBACK_TOOL_IDS = [
  'organize',
  'combine',
  'bates',
  'stamps',
  'forms',
  'ocr',
  'redact',
  'esign',
  'export',
  'centurion',
  'properties',
  'about',
  'privacy',
] as const;
export const FEEDBACK_PANEL_IDS = ['pages', 'bookmarks', 'comments'] as const;

/** What the attorney chose and typed on the panel. */
export interface FeedbackDraft {
  rating: FeedbackRating | null;
  topic: FeedbackTopicId | null;
  words: string;
  /** Null unless the "you may contact me" box is ticked. */
  contactEmail: string | null;
}

/** What the window looked like when the panel was opened. No document facts. */
export interface FeedbackContext {
  windowWidth: number;
  windowHeight: number;
  theme: 'light' | 'dark';
  tool: string | null;
  panel: string | null;
}

/** Exactly what is sent, field for field. The panel shows this as it is. */
export interface FeedbackPayload {
  v: 1;
  product: string;
  /** Made new for each piece; a resend carries the same one. */
  id: string;
  /** Random, made once per install. Not derived from hardware or an account. */
  install: string;
  written: string;
  rating: FeedbackRating | null;
  topic: FeedbackTopicId | null;
  words: string;
  email: string | null;
  app: string;
  os: string;
  window: string;
  theme: 'light' | 'dark';
  tool: string | null;
  panel: string | null;
}

export type FeedbackPreview =
  { ok: true; payload: FeedbackPayload } | { ok: false; message: string };

export type FeedbackWaitReason = 'offline' | 'no-endpoint' | 'limit';

export type FeedbackSendResult =
  /** The server stored it and gave it its number. */
  | { kind: 'sent'; number: number }
  /** Saved on this PC; it goes later. */
  | { kind: 'waiting'; why: FeedbackWaitReason; waiting: number }
  /** The server will never take this piece; it is kept aside, not sent again. */
  | { kind: 'refused'; message: string }
  /** Nothing was saved or sent: the draft is not sendable, or the outbox is full. */
  | { kind: 'not-saved'; message: string };

export interface FeedbackStatus {
  /** Pieces saved on this PC and not yet stored by the server. */
  waiting: number;
  endpointSet: boolean;
  /** The numbers given to pieces that were saved first and sent later, since the program started. */
  sentLater: number[];
  /** Pieces saved first that the server then refused for good, since the program started. */
  refusedLater: number;
  /** Set when a damaged outbox file was moved aside. */
  problem: string | null;
}

const SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function graphemes(text: string): string[] {
  return Array.from(SEGMENTER.segment(text), (part) => part.segment);
}

export function countCharacters(text: string): number {
  return graphemes(text).length;
}

/** The first `max` characters as a person sees them; never through a character. */
export function cutToCharacters(text: string, max: number): string {
  const parts = graphemes(text);
  return parts.length <= max ? text : parts.slice(0, max).join('');
}

// Control codes (line break and tab stay), invisible and direction-override
// characters, and the hidden "tag" letters. The zero-width joiner (U+200D) is
// kept: emoji are built with it. Code points, not a pattern, so no invisible
// character ever has to sit in this file.
const INVISIBLE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x00, 0x08],
  [0x0b, 0x0c],
  [0x0e, 0x1f],
  [0x7f, 0x9f],
  [0xad, 0xad],
  [0x61c, 0x61c],
  [0x180e, 0x180e],
  [0x200b, 0x200c],
  [0x200e, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0xfeff, 0xfeff],
  [0xfff9, 0xfffb],
  [0xe0000, 0xe007f],
];
const MARKS_PAST_FOUR = /(\p{M}{4})\p{M}+/gu;

function isInvisible(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return INVISIBLE_RANGES.some(([from, to]) => code >= from && code <= to);
}

/**
 * The words as they are stored: Windows line ends made plain, invisible
 * characters removed, a letter keeps at most four accents, ends trimmed. The
 * endpoint cleans the same way, so what the panel shows is what is kept.
 */
export function cleanFeedbackText(text: string): string {
  const visible = Array.from(text.replace(/\r\n?/g, '\n'))
    .filter((character) => !isInvisible(character))
    .join('');
  return visible.replace(MARKS_PAST_FOUR, '$1').trim();
}
