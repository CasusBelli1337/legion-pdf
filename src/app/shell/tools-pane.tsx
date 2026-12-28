/**
 * The left pane, Acrobat's "All tools": a list of every job by its full name,
 * and – once one is picked – that tool's panel, with a way back to the list.
 * Shut until asked for, so the document has the window to itself. It pushes the
 * document aside and never overlays it (UI golden rule 1).
 */

import { keyLabel } from '@shared/platform';
import { useState } from 'react';
import { ChevronLeft, Search, X } from 'lucide-react';
import { filterTools, withShortcut, type ToolEntry } from '../tool-catalog';
import { TYPE } from '@renderer/components/panel';
import { tipProps } from '../shortcuts';
import { CrashGuard } from '@renderer/components/crash-guard';
import { findToolPanel, type ToolPanel } from '../tool-registry';
import { useActiveSession, useAppStore } from '../store';
import {
  backToAllTools,
  closeToolsPane,
  useIsQuickCustomizing,
  useIsToolsPaneOpen,
} from './layout-store';
import { DOCK_SIZE } from './panel-size';
import { QuickToolsCustomize } from './quick-tools-customize';
import { ResizeHandle } from './resize-handle';
import { ToolsPaneFoot } from './tools-pane-foot';
import { usePanelWidth } from './use-panel-width';

const HEADER_BUTTON =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-muted ' +
  'transition-colors duration-150 hover:bg-armory-interactive hover:text-text-primary';

/** Shuts the pane and hands the keyboard back to the button that opened it. */
function closeAndReturn(): void {
  closeToolsPane();
  document.querySelector<HTMLElement>('[data-toolbar-entry="All tools"]')?.focus();
}

function CloseButton() {
  return (
    <button
      type="button"
      className={HEADER_BUTTON}
      onClick={closeAndReturn}
      aria-label="Close the tools pane"
      {...tipProps('Close the tools pane')}
    >
      <X size={15} aria-hidden />
    </button>
  );
}

function ToolRow({ tool, disabled }: { tool: ToolEntry; disabled: boolean }) {
  const Icon = tool.icon;
  return (
    <li>
      <button
        type="button"
        onClick={tool.run}
        disabled={disabled}
        {...(disabled
          ? tipProps('Open a PDF first', 'right')
          : { ...withShortcut(tool.hint, tool.id), 'data-tip-side': 'right' })}
        className="flex h-10 w-full items-center gap-3 rounded-md px-2 text-left transition-colors duration-150 hover:bg-armory-interactive disabled:opacity-(--opacity-disabled) disabled:hover:bg-transparent"
      >
        <Icon size={18} className="shrink-0 text-brand-400" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-ui text-text-primary">{tool.title}</span>
        {tool.shortcut !== undefined && (
          <kbd className="shrink-0 font-mono text-[11px] text-text-muted">
            {keyLabel(tool.shortcut)}
          </kbd>
        )}
      </button>
    </li>
  );
}

function ToolList() {
  const [query, setQuery] = useState('');
  const hasDocument = useActiveSession() !== null;
  const tools = filterTools(query);
  return (
    <>
      <div className="flex h-11 shrink-0 items-center justify-between pl-4 pr-2">
        <h2 className="text-sm font-semibold text-text-primary">All tools</h2>
        <CloseButton />
      </div>
      <label className="mx-3 mb-2 flex h-8 shrink-0 items-center gap-2 rounded-md border border-armory-border bg-armory-base px-2 focus-within:border-armory-focus">
        <Search size={14} className="shrink-0 text-text-muted" aria-hidden />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find a tool"
          aria-label="Find a tool"
          className="min-w-0 flex-1 bg-transparent text-ui text-text-primary placeholder:text-text-muted focus:outline-none"
        />
      </label>
      {!hasDocument && (
        <p className="mx-4 mb-2 text-xs text-text-muted">
          The grayed-out tools work on a document – open a PDF to use them.
        </p>
      )}
      <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-3">
        {tools.map((tool) => (
          <ToolRow key={tool.id} tool={tool} disabled={tool.needsDocument && !hasDocument} />
        ))}
        {tools.length === 0 && (
          <li className="px-2 py-3 text-xs text-text-muted">No tool matches "{query}".</li>
        )}
      </ul>
      <ToolsPaneFoot />
    </>
  );
}

/** Keyed by panel, so each panel's `useTitle` keeps its own hooks. */
function ToolHeader({ panel }: { panel: ToolPanel }) {
  return <PaneHeader title={panel.useTitle()} />;
}

/** The header every panel in the pane has: back to All tools, its name, close. */
function PaneHeader({ title }: { title: string }) {
  return (
    <div className="flex h-11 shrink-0 items-center gap-1 border-b border-armory-border px-2">
      <button
        type="button"
        className={HEADER_BUTTON}
        onClick={backToAllTools}
        aria-label="Back to All tools"
        {...tipProps('Back to All tools')}
      >
        <ChevronLeft size={16} aria-hidden />
      </button>
      <h2 className={`min-w-0 flex-1 truncate ${TYPE.title}`}>{title}</h2>
      <CloseButton />
    </div>
  );
}

/** The pane's face: the open tool's panel, the quick-tools customise panel, or the list. */
function PaneFace({ active }: { active: ToolPanel | null }) {
  const customizing = useIsQuickCustomizing();
  if (active !== null) {
    const ActivePanel = active.panel;
    return (
      <>
        <ToolHeader key={`${active.id}-header`} panel={active} />
        {/* The body scrolls under a fixed header, so a panel's action bar
            (PanelActions) can stay pinned to the foot of the pane. */}
        <div
          key={`${active.id}-body`}
          className="panel-enter flex min-h-0 flex-1 flex-col overflow-y-auto"
        >
          {/* Keyed by tool: opening another tool starts clean. */}
          <CrashGuard key={active.id} scope="tool">
            <ActivePanel />
          </CrashGuard>
        </div>
      </>
    );
  }
  if (customizing) {
    return (
      <>
        <PaneHeader key="quick-tools-header" title="Quick tools" />
        <div
          key="quick-tools-body"
          className="panel-enter flex min-h-0 flex-1 flex-col overflow-y-auto"
        >
          <QuickToolsCustomize />
        </div>
      </>
    );
  }
  return <ToolList />;
}

export function ToolsPane() {
  const activeToolId = useAppStore((state) => state.activeToolId);
  const isOpen = useIsToolsPaneOpen();
  const customizing = useIsQuickCustomizing();
  const dock = usePanelWidth(DOCK_SIZE, 'right');
  const active = findToolPanel(activeToolId);
  if (!isOpen) return null;
  const name = active?.title ?? (customizing ? 'Quick tools' : 'All tools');

  return (
    <div className="flex shrink-0 bg-armory-surface">
      <section
        className="flex min-w-0 flex-col"
        style={{ width: `${dock.width}px` }}
        aria-label={name}
      >
        <PaneFace active={active} />
      </section>
      <ResizeHandle control={dock} label="Tools pane width" />
    </div>
  );
}
