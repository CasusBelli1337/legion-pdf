/**
 * The feedback panel's controls: five faces, the topic chips, the words box
 * with its counter, and the contact line. Tokens only, no emoji – the faces are
 * line icons.
 */

import type { LucideIcon } from 'lucide-react';
import {
  FaceAngry,
  FaceGrinning,
  FaceNeutral,
  FaceSlightlyFrowning,
  FaceSlightlySmiling,
} from 'lucide-react';
import { FEEDBACK_RATINGS, FEEDBACK_TOPICS, countCharacters } from '@shared/options-feedback';
import type { FeedbackRating } from '@shared/options-feedback';
import { CHECK, INPUT, TEXTAREA, TYPE } from '@renderer/components/panel';
import { useRovingRadio } from '../../lib/roving-radio';
import { CUT_LINE, counterText } from './feedback-copy';
import { useFeedbackStore } from './feedback-store';

const FACES: Record<FeedbackRating, LucideIcon> = {
  1: FaceAngry,
  2: FaceSlightlyFrowning,
  3: FaceNeutral,
  4: FaceSlightlySmiling,
  5: FaceGrinning,
};

const ON = 'border-brand-700 bg-brand-700 text-text-on-brand';
const IDLE =
  'border-armory-border-strong text-text-secondary hover:bg-armory-interactive hover:text-text-primary';

/**
 * One radio group each (a single tab stop; arrows, Home and End pick). A click
 * on the picked choice still clears it, as the store has always allowed.
 */
export function Faces() {
  const rating = useFeedbackStore((state) => state.rating);
  const setRating = useFeedbackStore((state) => state.setRating);
  const radio = useRovingRadio(
    FEEDBACK_RATINGS.length,
    FEEDBACK_RATINGS.findIndex(({ value }) => value === rating),
    (index) => {
      const choice = FEEDBACK_RATINGS[index];
      if (choice !== undefined) setRating(choice.value);
    }
  );
  return (
    <div role="radiogroup" aria-label="How is it going?" className="grid grid-cols-5 gap-1.5">
      {FEEDBACK_RATINGS.map(({ value, label }, index) => {
        const Icon = FACES[value];
        return (
          <button
            key={value}
            type="button"
            {...radio(index)}
            onClick={() => setRating(value)}
            className={`flex flex-col items-center gap-1 rounded-md border px-1 py-2 transition-colors duration-150 ${
              rating === value ? ON : IDLE
            }`}
          >
            <Icon size={22} aria-hidden />
            <span className="text-xs">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function TopicChips() {
  const topic = useFeedbackStore((state) => state.topic);
  const setTopic = useFeedbackStore((state) => state.setTopic);
  const radio = useRovingRadio(
    FEEDBACK_TOPICS.length,
    FEEDBACK_TOPICS.findIndex(({ id }) => id === topic),
    (index) => {
      const choice = FEEDBACK_TOPICS[index];
      if (choice !== undefined) setTopic(choice.id);
    }
  );
  return (
    <div role="radiogroup" aria-label="What is it about?" className="flex flex-wrap gap-1.5">
      {FEEDBACK_TOPICS.map(({ id, label }, index) => (
        <button
          key={id}
          type="button"
          {...radio(index)}
          onClick={() => setTopic(id)}
          className={`rounded-full border px-2.5 py-1 text-xs transition-colors duration-150 ${
            topic === id ? ON : IDLE
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function WordsBox() {
  const words = useFeedbackStore((state) => state.words);
  const wasCut = useFeedbackStore((state) => state.wasCut);
  const setWords = useFeedbackStore((state) => state.setWords);
  return (
    <div className="flex flex-col gap-1">
      <textarea
        rows={4}
        value={words}
        onChange={(event) => setWords(event.target.value)}
        placeholder="What worked, what did not, what you wish it did"
        aria-label="Your feedback"
        className={`${TEXTAREA} resize-y`}
      />
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs text-warning" role="status">
          {wasCut ? CUT_LINE : ''}
        </span>
        <span className={`shrink-0 tabular-nums ${TYPE.help}`}>
          {counterText(countCharacters(words))}
        </span>
      </div>
    </div>
  );
}

export function ContactLine() {
  const wantsContact = useFeedbackStore((state) => state.wantsContact);
  const email = useFeedbackStore((state) => state.email);
  const setContact = useFeedbackStore((state) => state.setContact);
  const setEmail = useFeedbackStore((state) => state.setEmail);
  return (
    <div className="flex flex-col gap-2">
      <label className="flex cursor-pointer items-start gap-2">
        <input
          type="checkbox"
          checked={wantsContact}
          onChange={(event) => setContact(event.target.checked)}
          className={CHECK}
        />
        <span className="text-ui text-text-secondary">
          You may email me about this. Leave it unchecked to stay anonymous.
        </span>
      </label>
      {wantsContact && (
        <input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          aria-label="Your email address"
          autoComplete="off"
          spellCheck={false}
          className={INPUT}
        />
      )}
    </div>
  );
}
