/**
 * The Stamps panel holds five All tools jobs, one per tab. Each tab is the job
 * it opens, by that job's own name (`tool-catalog.ts`): the tab shows the
 * short name, the pane header the full one, so "Page numbers" is never
 * "Numbers" somewhere else.
 */

import type { LucideIcon } from 'lucide-react';
import { catalogEntry, toolShortTitle, toolTitle } from '@renderer/app/tool-catalog';
import { useStampsTabRequest, type StampsTabId } from './tab-request';

/** The All tools entry each tab is. */
export const TAB_TOOL: Readonly<Record<StampsTabId, string>> = {
  exhibit: 'exhibit',
  watermark: 'watermark',
  numbers: 'numbers',
  signature: 'signature',
  text: 'add-text',
};

export function tabLabel(tab: StampsTabId): string {
  return toolShortTitle(TAB_TOOL[tab]);
}

/** Each tab's icon: its job's icon in All tools and on the quick-tools bar. */
export const TAB_ICON: Readonly<Record<StampsTabId, LucideIcon>> = {
  exhibit: catalogEntry(TAB_TOOL.exhibit).icon,
  watermark: catalogEntry(TAB_TOOL.watermark).icon,
  numbers: catalogEntry(TAB_TOOL.numbers).icon,
  signature: catalogEntry(TAB_TOOL.signature).icon,
  text: catalogEntry(TAB_TOOL.text).icon,
};

/** The pane header while the Stamps panel is open: the name of the job on screen. */
export function useStampsTitle(): string {
  const showing = useStampsTabRequest((state) => state.showing);
  const asked = useStampsTabRequest((state) => state.tab);
  return toolTitle(TAB_TOOL[showing ?? asked]);
}
