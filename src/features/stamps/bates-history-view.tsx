/**
 * The Bates history on screen: where this prefix's last production ended, the
 * offer to continue from it, a plain warning when the chosen numbers were
 * already used, and the list of past prefixes with ways to forget them.
 *
 * Nothing here changes the form by itself. Every change is a button the
 * attorney presses, and the button says exactly what it will put in the form.
 */

import { useState } from 'react';
import {
  continueOffer,
  describeOverlap,
  describeRunEnd,
  offersToContinue,
  prefixSummaries,
  type BatesRun,
  type BatesRunKey,
} from './bates-history';
import type { BatesForm } from './bates-preview';
import { Caution } from './stamp-views';

const LINK =
  'rounded px-1 text-xs text-text-secondary underline-offset-2 hover:text-text-primary hover:underline';
const OFFER =
  'rounded-md border border-brand-500 px-2 py-1 text-xs font-medium text-brand-500 transition-colors duration-150 hover:bg-armory-interactive';
/** Two named, then a count: a long list of ranges is not read, it is skipped. */
const OVERLAPS_SHOWN = 2;

interface ContinueProps {
  runs: readonly BatesRun[];
  form: BatesForm;
  now: Date;
  /** The numbers this very document was last stamped with, if it was. */
  stampedHere: BatesRunKey | undefined;
  formChanged: boolean;
  onTake(patch: Pick<BatesForm, 'startNumber' | 'padWidth'>): void;
  onForget(prefix: string): void;
}

/** "MER ended at MER004512 on Dec 11 – 4,512 pages" and the offer to carry on. */
export function BatesContinue(props: ContinueProps) {
  const { runs, form, now, onTake, onForget } = props;
  const offer = continueOffer(runs, form);
  if (offer === null) return null;
  const isOffered =
    !offer.isCurrent && offersToContinue(offer.run, props.stampedHere, props.formChanged);
  return (
    <div className="flex flex-col gap-2 rounded-md border border-armory-border bg-armory-elevated p-2">
      <p className="text-xs leading-relaxed text-text-primary">
        {describeRunEnd(offer.run, now)}.
        {offer.isCurrent && ' These numbers pick up right after it.'}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {isOffered && (
          <button
            type="button"
            className={OFFER}
            onClick={() => onTake({ startNumber: offer.startNumber, padWidth: offer.padWidth })}
          >
            Continue from <span className="font-mono">{offer.label}</span>
          </button>
        )}
        <button type="button" className={LINK} onClick={() => onForget(offer.run.prefix)}>
          Forget this prefix
        </button>
      </div>
    </div>
  );
}

/** The ranges the chosen numbers would repeat, or nothing when they are new. */
export function BatesOverlap({ overlaps, now }: { overlaps: readonly BatesRun[]; now: Date }) {
  if (overlaps.length === 0) return null;
  const named = overlaps.slice(0, OVERLAPS_SHOWN).map((run) => describeOverlap(run, now));
  const more = overlaps.length - named.length;
  return (
    <Caution>
      {named.join(' ')}
      {more > 0 &&
        ` ${more} more earlier ${more === 1 ? 'range overlaps' : 'ranges overlap'} too.`}{' '}
      Applying these numbers would repeat them.
    </Caution>
  );
}

interface ListProps {
  runs: readonly BatesRun[];
  now: Date;
  onUse(prefix: string): void;
  onForget(prefix: string): void;
  onClear(): void;
}

function ClearHistory({ onClear }: { onClear(): void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className={LINK} onClick={() => setAsking(true)}>
        Clear history
      </button>
    );
  }
  return (
    <span className="flex items-center gap-2 text-xs text-text-secondary">
      Forget every prefix?
      <button type="button" className={LINK} onClick={onClear}>
        Yes, clear it
      </button>
      <button type="button" className={LINK} onClick={() => setAsking(false)}>
        Keep it
      </button>
    </span>
  );
}

/** Every prefix used before, newest first, folded away until it is wanted. */
export function BatesHistoryList({ runs, now, onUse, onForget, onClear }: ListProps) {
  const summaries = prefixSummaries(runs);
  if (summaries.length === 0) return null;
  return (
    <details className="rounded-md border border-armory-border p-2">
      <summary className="cursor-pointer text-xs text-text-secondary">
        Past productions ({summaries.length})
      </summary>
      <ul className="mt-2 flex flex-col gap-2">
        {summaries.map((run) => (
          <li key={run.prefix} className="flex flex-col gap-1">
            <span className="text-xs leading-relaxed text-text-primary">
              {describeRunEnd(run, now)}
            </span>
            <span className="flex gap-2">
              <button type="button" className={LINK} onClick={() => onUse(run.prefix)}>
                Use this prefix
              </button>
              <button type="button" className={LINK} onClick={() => onForget(run.prefix)}>
                Forget
              </button>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-2 border-t border-armory-border pt-2">
        <ClearHistory onClear={onClear} />
      </div>
    </details>
  );
}
