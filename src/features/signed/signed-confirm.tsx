/**
 * The one question asked about a signed document, once: a change has taken its
 * digital signature out – keep the signed file and put the changed version in
 * a new one, go on, or take the change back.
 *
 * Same visual family as the redaction and signature-flatten confirmations, on
 * purpose: an attorney should recognise "this cannot be put back by saving" on
 * sight. The card takes focus, not a button, so a stray Enter answers nothing.
 */

import { BUTTON } from '@renderer/components/panel';
import { useEffect, useRef } from 'react';
import type { SignatureRemoval } from '@shared/signed-pdf';
import {
  ANYWAY_LABEL,
  askCancelNote,
  askExplanation,
  askHeading,
  ON_DISK_NOTE,
  SAVE_COPY_LABEL,
  SAVE_COPY_NOTE,
} from './signed-messages';
import type { SignedAsk } from './signed-messages';
import { isPlainKey } from '@renderer/lib/keys';

export type SignedChoice = 'copy' | 'anyway' | 'cancel';

export interface SignedConfirmProps {
  ask: SignedAsk;
  removal: SignatureRemoval;
  onChoice(choice: SignedChoice): void;
}

const QUIET = BUTTON.secondary;

export function SignedConfirm({ ask, removal, onChoice }: SignedConfirmProps) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => card.current?.focus(), []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isPlainKey(event, 'Escape')) onChoice('cancel');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onChoice]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-armory-base/80 p-6"
      role="dialog"
      aria-modal="true"
      aria-label={askHeading(ask, removal)}
    >
      <div
        ref={card}
        tabIndex={-1}
        className="flex w-full max-w-md flex-col gap-3 rounded-lg border border-armory-border-strong bg-armory-surface p-4 shadow-glow focus:outline-none"
      >
        <h2 className="text-ui font-medium text-text-primary">{askHeading(ask, removal)}</h2>
        <p className="text-xs leading-relaxed text-text-primary">{askExplanation(removal)}</p>
        <p className="text-xs leading-relaxed text-text-secondary">{ON_DISK_NOTE}</p>
        <p className="text-xs leading-relaxed text-text-secondary">
          {SAVE_COPY_NOTE} {askCancelNote(ask, removal)}
        </p>
        <div className="flex flex-col gap-2 pt-1">
          <button type="button" onClick={() => onChoice('copy')} className={BUTTON.primary}>
            {SAVE_COPY_LABEL}
          </button>
          <button type="button" onClick={() => onChoice('anyway')} className={QUIET}>
            {ANYWAY_LABEL[ask]}
          </button>
          <button type="button" onClick={() => onChoice('cancel')} className={QUIET}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
