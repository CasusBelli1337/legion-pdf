// #seam:quick-tools
/**
 * The quick-tools bar: the handful of tools a litigator uses on most
 * documents, one click from the page. Everything else is under All tools.
 * Config over code – the bar is this list, in this order.
 */

import type { LucideIcon } from 'lucide-react';
import { MousePointer2 } from 'lucide-react';
import type { MarkupToolState } from '@renderer/features/markup/markup-tool';
import type { StampsTabId } from '@renderer/features/stamps/tab-request';
import type { TextTool } from '@renderer/features/stamps/text-actions';
import { catalogEntry } from '../tool-catalog';
import {
  armComment,
  armHighlight,
  armText,
  backToSelect,
  openStamps,
  removeHiddenInformation,
  toggleTool,
} from '../tool-actions';

/** Everything a button needs to know to show itself pressed. */
export interface QuickState {
  markup: MarkupToolState;
  text: TextTool;
  toolId: string | null;
  stampsTab: StampsTabId | null;
}

export interface QuickTool {
  id: string;
  label: string;
  /** What the tooltip adds after the name. */
  hint: string;
  icon: LucideIcon;
  run(): void;
  isOn(state: QuickState): boolean;
  /** A rule above this button, separating the groups. */
  startsGroup?: boolean;
}

/** A panel's button gives way to a tool armed on the page: that is what a click does now. */
const onPanel =
  (toolId: string) =>
  (state: QuickState): boolean =>
    state.toolId === toolId && state.markup === 'off' && state.text === 'off';

const onStampsTab =
  (tab: StampsTabId) =>
  (state: QuickState): boolean =>
    onPanel('stamps')(state) && state.stampsTab === tab;

interface QuickBehavior {
  run(): void;
  isOn(state: QuickState): boolean;
  startsGroup?: boolean;
  /** What the tooltip says the click does, where the bar's click differs from All tools'. */
  hint?: string;
}

/**
 * A bar button for an All tools job: its name, hint and icon are the catalog's
 * (`#seam:tool-catalog`), so the bar never calls a tool something else. The
 * bar is icons only; the tooltip and the screen reader get the full name.
 */
function fromCatalog(id: string, behavior: QuickBehavior): QuickTool {
  const entry = catalogEntry(id);
  return { id, label: entry.title, hint: entry.hint, icon: entry.icon, ...behavior };
}

export const QUICK_TOOLS: readonly QuickTool[] = [
  {
    id: 'select',
    label: 'Select',
    hint: 'Select and copy text',
    icon: MousePointer2,
    run: backToSelect,
    // Only when nothing else is armed or open: one button reads as on, never two.
    isOn: (state) => state.markup === 'off' && state.text === 'off' && state.toolId === null,
  },
  fromCatalog('highlight', {
    run: armHighlight,
    isOn: (state) => state.markup === 'highlight',
    startsGroup: true,
  }),
  fromCatalog('comment', { run: armComment, isOn: (state) => state.markup === 'comment' }),
  fromCatalog('add-text', {
    run: () => armText('text'),
    isOn: (state) => state.text === 'text',
    // The bar arms the box at once, where All tools opens the panel first.
    hint: 'Draw a box on the page and type in it',
  }),
  fromCatalog('signature', { run: () => openStamps('signature'), isOn: onStampsTab('signature') }),
  fromCatalog('exhibit', {
    run: () => openStamps('exhibit'),
    isOn: onStampsTab('exhibit'),
    startsGroup: true,
  }),
  fromCatalog('redact', {
    run: () => toggleTool('redact'),
    isOn: onPanel('redact'),
  }),
  fromCatalog('scrub', { run: removeHiddenInformation, isOn: () => false }),
  fromCatalog('centurion', {
    run: () => toggleTool('centurion'),
    isOn: onPanel('centurion'),
    startsGroup: true,
  }),
];
