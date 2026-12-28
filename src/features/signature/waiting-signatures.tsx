/**
 * Placed signatures that are not in the file yet, kept on the page whatever
 * tool is open. The signature panel draws them itself, with the handles that
 * move them; everywhere else they are drawn here, seen and never in the way of
 * a click (the same rule as redact/use-pending-marks.ts).
 */

import type { PageOverlayContext } from '@renderer/components/viewer';
import { highestOf } from '@renderer/features/stamps/highest-of';
import { WaitingLabel } from '@renderer/features/stamps/waiting-label';
import { placedBoxOf, sourceOf } from './placed-box';
import type { LivePlacement } from './placement-store';

const WAITING_LABEL = 'Placed – not saved yet';

interface WaitingSignaturesProps {
  context: PageOverlayContext;
  placements: readonly LivePlacement[];
}

export function WaitingSignatures({ context, placements }: WaitingSignaturesProps) {
  const drawn = placements
    .filter((placement) => placement.page === context.page)
    .map((placement) => ({ placement, ...placedBoxOf(placement, context) }));
  const highest = highestOf(drawn);
  if (highest === null) return null;
  return (
    <>
      {drawn.map(({ placement, left, top, width, height }) => (
        <img
          key={placement.id}
          src={sourceOf(placement)}
          alt=""
          draggable={false}
          className="absolute object-contain opacity-70 outline outline-1 outline-dashed outline-brand-500/70"
          style={{ left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` }}
        />
      ))}
      <WaitingLabel at={highest} text={WAITING_LABEL} />
    </>
  );
}
