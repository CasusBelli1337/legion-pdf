/**
 * One Stamps tab. The pane is 280 to 520 pixels wide and the five names need
 * about 380 (`stamps-tabs-fit.ts` measures), so in a narrow pane the tabs not
 * on screen show only their icon (the same icon as in All tools), named in a
 * tooltip and to a screen reader.
 */

import { TAB } from '@renderer/components/panel';
import { tipProps } from '@renderer/app/shortcuts';
import { TAB_SHAPE } from './stamps-tabs-fit';
import { TAB_ICON, tabLabel } from './stamps-title';
import type { StampsTabId } from './tab-request';

interface StampTabProps {
  tab: StampsTabId;
  on: boolean;
  /** Its name written out; otherwise its icon alone. */
  named: boolean;
  onSelect(): void;
}

export function StampTab({ tab, on, named, onSelect }: StampTabProps) {
  const Icon = TAB_ICON[tab];
  const label = tabLabel(tab);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      aria-label={named ? undefined : label}
      onClick={onSelect}
      {...(named ? {} : tipProps(label))}
      className={`${TAB_SHAPE} ${on ? TAB.on : TAB.off}`}
    >
      {!named && <Icon size={15} aria-hidden />}
      {named && label}
    </button>
  );
}
