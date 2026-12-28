/**
 * The quick-tools bar: a small floating strip of icons at the left of the page,
 * where Acrobat keeps its own. It sits in a gutter of its own rather than on
 * top of the page, so it never hides the first words of a line (UI golden
 * rule 1). Each button names itself on hover, and the armed one stays pressed.
 *
 * Select is always first. The rest is the attorney's own choice, made in the
 * panel the "…" button opens in the left pane (quick-tools-customize.tsx),
 * where every panel opens, right beside the bar.
 */

import { Fragment } from 'react';
import { Ellipsis } from 'lucide-react';
import { useActiveSession } from '../store';
import { withShortcut } from '../tool-catalog';
import type { QuickState, QuickTool } from './quick-tools-config';
import { QuickButton } from './quick-button';
import { SELECT_TOOL, toolsFor } from './quick-tools-choices';
import { toggleQuickCustomize, useIsQuickCustomizing } from './layout-store';
import { useQuickLayout } from './quick-tools-layout';
import { isLockable, lockableClick, useLockedTool } from './tool-lock';
import { readQuickState, useQuickState } from './use-quick-state';

function Rule() {
  return <span className="h-px w-6 shrink-0 bg-armory-border" />;
}

function lockNote(tool: QuickTool, locked: boolean): string | undefined {
  if (!isLockable(tool.id)) return undefined;
  return locked ? 'Kept on – Esc or Select to stop' : 'Double-click (or Shift+Enter) to keep it on';
}

function ToolButton({
  tool,
  state,
  locked,
}: {
  tool: QuickTool;
  state: QuickState;
  locked: boolean;
}) {
  const click = lockableClick(tool.id, tool.run, () => tool.isOn(readQuickState()));
  const tip = withShortcut(tool.hint, tool.id);
  return (
    <QuickButton
      label={tool.label}
      hint={tip['data-tip']}
      keyshortcuts={tip['aria-keyshortcuts']}
      icon={tool.icon}
      isOn={tool.isOn(state)}
      locked={locked}
      lockNote={lockNote(tool, locked)}
      onClick={click.onClick}
      onDoubleClick={click.onDoubleClick}
    />
  );
}

function QuickBar() {
  const isCustomizing = useIsQuickCustomizing();
  const state = useQuickState();
  const lockedId = useLockedTool();
  const tools = toolsFor(useQuickLayout((layout) => layout.ids));

  return (
    <nav
      aria-label="Quick tools"
      className="flex max-h-full min-h-0 flex-col items-center gap-1 rounded-xl border border-armory-border bg-armory-elevated p-1 shadow-glow-sm"
    >
      <div className="no-scrollbar flex min-h-0 flex-col items-center gap-1 overflow-y-auto">
        <ToolButton tool={SELECT_TOOL} state={state} locked={false} />
        {tools.length > 0 && <Rule />}
        {tools.map((tool, index) => (
          <Fragment key={tool.id}>
            {index > 0 && tool.startsGroup === true && <Rule />}
            <ToolButton tool={tool} state={state} locked={lockedId === tool.id} />
          </Fragment>
        ))}
      </div>
      <Rule />
      <QuickButton
        label="More"
        hint="Choose the tools on this bar, or see All tools"
        icon={Ellipsis}
        isOn={isCustomizing}
        expands="quick-tools-customize"
        onClick={(event) => {
          // A double-click would open the panel and shut it again.
          if (event.detail < 2) toggleQuickCustomize();
        }}
      />
    </nav>
  );
}

export function QuickTools() {
  const hasDocument = useActiveSession() !== null;
  const hidden = useQuickLayout((layout) => layout.hidden);
  if (!hasDocument || hidden) return null;

  return (
    <div className="flex min-h-0 w-14 shrink-0 flex-col items-center bg-armory-canvas py-3">
      <QuickBar />
    </div>
  );
}
