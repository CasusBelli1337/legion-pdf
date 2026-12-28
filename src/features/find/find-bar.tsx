/**
 * The hits for a text search: a strip under the toolbar (it pushes the pages
 * down, never covers them) with the count, next/previous, live progress while
 * a long document is searched, a line naming any page the search had to leave
 * out (too large to draw), and the hit list. The words themselves are
 * typed in the toolbar's find box (find-box.tsx), which Enter steps from.
 *
 * The keys are handled on the strip as a whole, so once the attorney has
 * clicked into the result list Up and Down walk the hits there too – and each
 * step takes the viewer to that hit's page.
 */

import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { shortcutProps } from '../../app/shortcuts';
import { useViewerApi } from '../../components/viewer';
import { useFind, type FindState } from './use-find';
import { findKeyAction } from './find-keys';
import { useFindHighlights } from './find-highlights';
import { FindResults } from './find-results';
import { statusOf } from './find-status';

const ICON_BUTTON =
  'flex h-6 w-6 items-center justify-center rounded text-text-muted transition-colors ' +
  'duration-150 hover:bg-armory-interactive hover:text-text-primary ' +
  'disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled)';

function FindControls({ find, onClose }: { find: FindState; onClose(): void }) {
  return (
    <div className="flex h-9 items-center gap-2 px-3">
      {find.progress !== null && (
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-500" />
      )}
      <span className="min-w-0 truncate text-xs text-text-secondary">{statusOf(find)}</span>
      <button
        type="button"
        className={ICON_BUTTON}
        onClick={() => find.step(-1)}
        disabled={find.matches.length === 0}
        aria-label="Previous match"
        {...shortcutProps('Previous match', 'Shift+Enter')}
      >
        <ChevronUp size={13} aria-hidden />
      </button>
      <button
        type="button"
        className={ICON_BUTTON}
        onClick={() => find.step(1)}
        disabled={find.matches.length === 0}
        aria-label="Next match"
        {...shortcutProps('Next match', 'Enter')}
      >
        <ChevronDown size={13} aria-hidden />
      </button>
      <button
        type="button"
        className={`${ICON_BUTTON} ml-auto`}
        onClick={onClose}
        aria-label="Close find"
        {...shortcutProps('Close', 'Esc')}
      >
        <X size={13} aria-hidden />
      </button>
    </div>
  );
}

export function FindBar({ onClose }: { onClose(): void }) {
  const api = useViewerApi();
  const find = useFind(api);
  useFindHighlights(api, find.matches, find.active);

  const onKeyDown = (event: React.KeyboardEvent): void => {
    const action = findKeyAction(event, find.matches.length > 0);
    if (action === null || action === 'search') return;
    // Stops the result list scrolling under the arrows.
    event.preventDefault();
    if (action === 'next') find.step(1);
    if (action === 'previous') find.step(-1);
    if (action === 'close') onClose();
  };

  return (
    <div
      onKeyDown={onKeyDown}
      className="flex shrink-0 flex-col border-b border-armory-border bg-armory-elevated"
    >
      <FindControls find={find} onClose={onClose} />
      {find.leftOut !== null && find.progress === null && (
        <p role="status" className="border-t border-armory-border px-3 py-1.5 text-xs text-warning">
          {find.leftOut}
        </p>
      )}
      <FindResults matches={find.matches} active={find.active} onSelect={find.goTo} />
    </div>
  );
}
