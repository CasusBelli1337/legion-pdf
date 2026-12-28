/**
 * The foot of the All tools list: the way back to a quick-tools bar that was
 * hidden, "Show hints again", About and updates, and what a free program owes
 * its users – its privacy note, its source code and its licenses. The Help
 * and View menus that would otherwise hold these are hidden with the rest of
 * the menu bar, so this is where they can be clicked.
 */

import { useState } from 'react';
import { PanelLeft } from 'lucide-react';
import { PRODUCT_NAME } from '@shared/product';
import { openLicenses, openPrivacy, openSourceCode } from '@renderer/features/about';
import { runMenuAction } from '../menu-actions';
import { useHintsSeen } from './first-hints';
import { useQuickLayout } from './quick-tools-layout';

const LINK =
  'whitespace-nowrap rounded-sm text-xs text-text-muted underline-offset-2 transition-colors duration-150 ' +
  'hover:text-text-primary hover:underline';

function ShowQuickTools() {
  const hidden = useQuickLayout((layout) => layout.hidden);
  const setHidden = useQuickLayout((layout) => layout.setHidden);
  if (!hidden) return null;
  return (
    <button
      type="button"
      onClick={() => setHidden(false)}
      className="flex items-center gap-1.5 self-start rounded-md border border-armory-border-strong px-2 py-1 text-xs text-text-primary transition-colors duration-150 hover:bg-armory-interactive"
    >
      <PanelLeft size={13} className="text-brand-400" aria-hidden />
      Show the quick tools bar
    </button>
  );
}

function ShowHintsAgain() {
  const seenCount = useHintsSeen((state) => state.seen.length);
  const reset = useHintsSeen((state) => state.reset);
  const [wasReset, setWasReset] = useState(false);
  if (wasReset) {
    return <span className="text-xs text-text-muted">Hints will show again.</span>;
  }
  if (seenCount === 0) return null;
  return (
    <button
      type="button"
      className={LINK}
      onClick={() => {
        reset();
        setWasReset(true);
      }}
    >
      Show hints again
    </button>
  );
}

export function ToolsPaneFoot() {
  return (
    <div className="flex shrink-0 flex-col gap-2 border-t border-armory-border px-4 py-2.5">
      <ShowQuickTools />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" className={LINK} onClick={() => runMenuAction('about')}>
          About {PRODUCT_NAME}
        </button>
        <button type="button" className={LINK} onClick={() => runMenuAction('checkForUpdates')}>
          Check for updates
        </button>
        <button type="button" className={LINK} onClick={() => runMenuAction('sendFeedback')}>
          Send feedback
        </button>
        <button type="button" className={LINK} onClick={openPrivacy}>
          Privacy
        </button>
        <button type="button" className={LINK} onClick={openSourceCode}>
          Source code
        </button>
        <button type="button" className={LINK} onClick={() => void openLicenses()}>
          Licenses
        </button>
        <ShowHintsAgain />
      </div>
    </div>
  );
}
