/**
 * The passages a document prompt asks the attorney to look at. Each has a
 * "Show me" that scrolls the page to the spot and outlines it there, so "could
 * not check" is something to look at rather than a sentence to worry about;
 * "Redact this spot" hands the same box to the redaction tool as a pending
 * mark; and a group may carry one unticked choice ("Remove this text too").
 * The outline stays until another spot is shown or the prompt closes.
 */

import { createElement, useEffect } from 'react';
import type { ReactNode } from 'react';
import { CHECK, LINK } from '@renderer/components/panel';
import { useViewerApi } from '@renderer/components/viewer';
import type { PageOverlayContext } from '@renderer/components/viewer/viewer-types';
import { showSpot, toggleLine, useDocumentPromptStore } from './document-prompt';
import type { PromptSpot, SpotGroup } from './document-prompt';
import { markForRedaction } from './spot-redaction';

const OVERLAY_ID = 'prompt-spot';
/** Room around the passage, in CSS pixels, so the outline does not sit on the letters. */
const MARGIN = 4;

function outlineFor(context: PageOverlayContext, spot: PromptSpot): ReactNode {
  if (context.page !== spot.page) return null;
  const box = context.toLocalBox(spot.box);
  return createElement('span', {
    'data-prompt-spot': spot.page,
    className: 'pointer-events-none absolute rounded-sm border-2 border-warning bg-warning/10',
    style: {
      left: `${box.left - MARGIN}px`,
      top: `${box.top - MARGIN}px`,
      width: `${box.width + 2 * MARGIN}px`,
      height: `${box.height + 2 * MARGIN}px`,
    },
  });
}

function sameSpot(first: PromptSpot | null, second: PromptSpot): boolean {
  return first !== null && first.page === second.page && first.box === second.box;
}

function GroupAction({ action }: { action: NonNullable<SpotGroup['action']> }) {
  const ticked = useDocumentPromptStore((state) => state.ticked.includes(action.id));
  return (
    <label className="flex cursor-pointer items-start gap-2">
      <input
        type="checkbox"
        className={CHECK}
        checked={ticked}
        onChange={() => toggleLine(action.id)}
      />
      <span className="text-xs leading-relaxed text-text-primary">{action.label}</span>
    </label>
  );
}

interface SpotRowProps {
  spot: PromptSpot;
  redact: boolean;
  pressed: boolean;
  onShow(spot: PromptSpot): void;
  onRedact(spot: PromptSpot): void;
}

function SpotRow({ spot, redact, pressed, onShow, onRedact }: SpotRowProps) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5">
      <button type="button" className={LINK} aria-pressed={pressed} onClick={() => onShow(spot)}>
        Show me – page {spot.page}
      </button>
      {redact && (
        <button type="button" className={LINK} onClick={() => onRedact(spot)}>
          Redact this spot
        </button>
      )}
    </span>
  );
}

export function PromptSpots({ docId, groups }: { docId: string; groups: readonly SpotGroup[] }) {
  const api = useViewerApi();
  const shown = useDocumentPromptStore((state) => state.shown);

  useEffect(() => {
    if (api === null || shown === null) return;
    return api.registerOverlay(OVERLAY_ID, (context) => outlineFor(context, shown));
    // The api object changes with every scroll; the overlay only depends on the document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api?.docId, shown]);

  const show = (spot: PromptSpot): void => {
    showSpot(spot);
    api?.goToPage(spot.page, spot.box);
  };
  const redact = (spot: PromptSpot): void => {
    markForRedaction(docId, spot, useDocumentPromptStore.getState().prompt?.spotsReadOn);
    show(spot);
  };

  return (
    <ul className="flex max-h-48 flex-col gap-2 overflow-y-auto pr-1">
      {groups.map((group) => (
        <li key={group.line} className="flex flex-col gap-0.5">
          <span className="text-xs leading-relaxed text-warning">{group.line}</span>
          {group.spots.map((spot, index) => (
            <SpotRow
              key={`${spot.page}-${index}`}
              spot={spot}
              redact={group.redact === true}
              pressed={sameSpot(shown, spot)}
              onShow={show}
              onRedact={redact}
            />
          ))}
          {group.action !== undefined && <GroupAction action={group.action} />}
        </li>
      ))}
    </ul>
  );
}
