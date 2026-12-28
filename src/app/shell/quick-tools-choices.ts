/**
 * Every tool the quick-tools bar can carry: its own default set first
 * (`quick-tools-config.ts`, `#seam:quick-tools`), then the rest of All tools
 * (`#seam:tool-catalog`), each adapted to a bar button. The attorney picks from
 * this list in the bar's "…" panel.
 *
 * A tool on both lists keeps its quick-bar form: the bar's "Add text" arms the
 * tool on the page at once, where All tools' "Add or cover text" opens a panel.
 */

import { TOOL_CATALOG, type ToolEntry } from '../tool-catalog';
import { QUICK_TOOLS, type QuickState, type QuickTool } from './quick-tools-config';

/** Always first on the bar and never offered for removal: it is the way back to a plain click. */
export const SELECT_ID = 'select';

const onStampsTab =
  (tab: string) =>
  (state: QuickState): boolean =>
    state.toolId === 'stamps' && state.stampsTab === tab;

/**
 * How an All tools entry shows itself pressed. Most open the panel of the same
 * id, so that is the rule for any id not named here.
 */
const PRESSED_BY_ID: Readonly<Record<string, (state: QuickState) => boolean>> = {
  'edit-text': (state) => state.text === 'edit',
  watermark: onStampsTab('watermark'),
  numbers: onStampsTab('numbers'),
  create: () => false,
};

function fromCatalog(entry: ToolEntry): QuickTool {
  return {
    id: entry.id,
    label: entry.title,
    hint: entry.hint,
    icon: entry.icon,
    run: entry.run,
    isOn: PRESSED_BY_ID[entry.id] ?? ((state) => state.toolId === entry.id),
  };
}

function selectTool(): QuickTool {
  const tool = QUICK_TOOLS.find((candidate) => candidate.id === SELECT_ID);
  if (tool === undefined) throw new Error('The quick-tools config has lost its Select button.');
  return tool;
}

export const SELECT_TOOL: QuickTool = selectTool();

const QUICK_IDS = new Set(QUICK_TOOLS.map((tool) => tool.id));

/** Everything the "…" panel offers, in the order it lists the unticked ones. */
export const CHOOSABLE_TOOLS: readonly QuickTool[] = [
  ...QUICK_TOOLS.filter((tool) => tool.id !== SELECT_ID),
  ...TOOL_CATALOG.filter((entry) => !QUICK_IDS.has(entry.id)).map(fromCatalog),
];

export const CHOOSABLE_IDS: readonly string[] = CHOOSABLE_TOOLS.map((tool) => tool.id);

/** The bar as shipped, after Select. */
export const DEFAULT_QUICK_IDS: readonly string[] = QUICK_TOOLS.filter(
  (tool) => tool.id !== SELECT_ID
).map((tool) => tool.id);

const BY_ID = new Map(CHOOSABLE_TOOLS.map((tool) => [tool.id, tool]));

/** The tools for `ids`, in that order; an id this build does not know is skipped. */
export function toolsFor(ids: readonly string[]): QuickTool[] {
  return ids.flatMap((id) => {
    const tool = BY_ID.get(id);
    return tool === undefined ? [] : [tool];
  });
}
