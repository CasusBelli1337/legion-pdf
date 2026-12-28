/**
 * The feedback panel's state. Kept in a store rather than in the panel so what
 * was typed survives the panel being closed and opened again. It lives in
 * memory only: a draft, and above all the email address, is never written to
 * disk by the renderer.
 */

import { create } from 'zustand';
import { FEEDBACK_WORDS_MAX, countCharacters, cutToCharacters } from '@shared/options-feedback';
import type {
  FeedbackContext,
  FeedbackDraft,
  FeedbackRating,
  FeedbackSendResult,
  FeedbackStatus,
  FeedbackTopicId,
} from '@shared/options-feedback';
import { isHandedOver } from './feedback-copy';

export interface FeedbackState {
  rating: FeedbackRating | null;
  topic: FeedbackTopicId | null;
  words: string;
  /** A paste ran past the limit and was cut; the panel says so. */
  wasCut: boolean;
  wantsContact: boolean;
  email: string;
  isSending: boolean;
  result: FeedbackSendResult | null;
  status: FeedbackStatus | null;
  /** What the window looked like when the panel was opened. */
  context: FeedbackContext | null;
  setRating(rating: FeedbackRating): void;
  setTopic(topic: FeedbackTopicId): void;
  setWords(words: string): void;
  setContact(wantsContact: boolean): void;
  setEmail(email: string): void;
  setSending(isSending: boolean): void;
  setResult(result: FeedbackSendResult | null): void;
  setStatus(status: FeedbackStatus | null): void;
  setContext(context: FeedbackContext): void;
  /** Empties what was sent. The contact choice stays for the next piece. */
  clearDraft(): void;
}

/**
 * Starting the next piece puts away the receipt of the last one ("Thanks – sent
 * as feedback #344"), so it is never read as being about the new words. A
 * refusal stays: it is about the words still on the panel.
 */
function nextPiece(state: FeedbackState): Pick<FeedbackState, 'result'> {
  const { result } = state;
  return { result: result !== null && isHandedOver(result) ? null : result };
}

export const useFeedbackStore = create<FeedbackState>((set) => ({
  rating: null,
  topic: null,
  words: '',
  wasCut: false,
  wantsContact: false,
  email: '',
  isSending: false,
  result: null,
  status: null,
  context: null,
  // A second press on the chosen face or chip takes the choice back.
  setRating: (rating) =>
    set((state) => ({ ...nextPiece(state), rating: state.rating === rating ? null : rating })),
  setTopic: (topic) =>
    set((state) => ({ ...nextPiece(state), topic: state.topic === topic ? null : topic })),
  setWords: (words) => {
    const wasCut = countCharacters(words) > FEEDBACK_WORDS_MAX;
    const kept = wasCut ? cutToCharacters(words, FEEDBACK_WORDS_MAX) : words;
    set((state) => ({ ...nextPiece(state), words: kept, wasCut }));
  },
  setContact: (wantsContact) => set({ wantsContact }),
  setEmail: (email) => set({ email }),
  setSending: (isSending) => set({ isSending }),
  setResult: (result) => set({ result }),
  setStatus: (status) => set({ status }),
  setContext: (context) => set({ context }),
  clearDraft: () => set({ rating: null, topic: null, words: '', wasCut: false }),
}));

/** The draft as it would be sent: the email only when the box is ticked. */
export function draftOf(state: FeedbackState): FeedbackDraft {
  return {
    rating: state.rating,
    topic: state.topic,
    words: state.words,
    contactEmail: state.wantsContact ? state.email : null,
  };
}

/** Send needs a face or some words, as on the server. */
export function canSend(state: FeedbackState): boolean {
  return !state.isSending && (state.rating !== null || state.words.trim() !== '');
}
