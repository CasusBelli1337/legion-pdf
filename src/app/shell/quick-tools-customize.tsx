/**
 * The panel the quick-tools bar's "…" opens: tick tools on and off from the
 * whole of All tools, put them in order (drag, or the arrow buttons for the
 * keyboard), hide the bar, or put it back as shipped. It opens in the left
 * pane like every other panel (tools-pane.tsx draws its header), right beside
 * the bar it changes, and pushes the document aside, never over it.
 */

import { useEffect, useState } from 'react';
import type { DragEvent } from 'react';
import { ChevronDown, ChevronUp, GripVertical } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Button, PanelActions, PanelBody, TYPE } from '@renderer/components/panel';
import { useAppStore } from '../store';
import { isTypingTarget } from './armed-tool';
import { closeToolsPane } from './layout-store';
import type { QuickTool } from './quick-tools-config';
import { CHOOSABLE_TOOLS, toolsFor } from './quick-tools-choices';
import { useQuickLayout } from './quick-tools-layout';
import { useFocusReturn } from './use-focus-return';

/** Marks a drag as a quick tool being reordered, so nothing else takes it for a file. */
const DRAG_TYPE = 'application/x-legion-quick-tool';

const ICON_BUTTON =
  'flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-muted transition-colors ' +
  'duration-150 hover:bg-armory-interactive hover:text-text-primary aria-disabled:opacity-(--opacity-disabled) ' +
  'aria-disabled:hover:bg-transparent';

function IconButton(props: {
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
  onClick(): void;
}) {
  const Icon = props.icon;
  return (
    <button
      type="button"
      className={ICON_BUTTON}
      // aria-disabled, not disabled: moving a tool to the top must not throw the
      // keyboard focus off the button that just did it.
      onClick={() => props.disabled !== true && props.onClick()}
      aria-disabled={props.disabled}
      aria-label={props.label}
      title={props.label}
    >
      <Icon size={14} aria-hidden />
    </button>
  );
}

function ToolLabel({ tool, checked }: { tool: QuickTool; checked: boolean }) {
  const toggle = useQuickLayout((layout) => layout.toggle);
  const Icon = tool.icon;
  return (
    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1" title={tool.hint}>
      <input
        type="checkbox"
        checked={checked}
        onChange={() => toggle(tool.id)}
        className="h-3.5 w-3.5 shrink-0 accent-brand-700"
      />
      <Icon size={15} className="shrink-0 text-brand-400" aria-hidden />
      <span className="min-w-0 text-ui leading-snug text-text-primary">{tool.label}</span>
    </label>
  );
}

interface DragState {
  from: number | null;
  over: number | null;
}

function dropLine(drag: DragState, index: number): string {
  if (drag.from === null || drag.over !== index || drag.from === index) return 'border-transparent';
  return drag.from < index
    ? 'border-b-brand-500 border-t-transparent'
    : 'border-t-brand-500 border-b-transparent';
}

function ShownList({ tools }: { tools: readonly QuickTool[] }) {
  const move = useQuickLayout((layout) => layout.move);
  const [drag, setDrag] = useState<DragState>({ from: null, over: null });
  const end = (): void => setDrag({ from: null, over: null });
  const onDrop = (event: DragEvent, index: number): void => {
    event.preventDefault();
    const tool = drag.from === null ? undefined : tools[drag.from];
    if (tool !== undefined) move(tool.id, index);
    end();
  };

  return (
    <ul aria-label="On the bar" className="flex flex-col">
      {tools.map((tool, index) => (
        <li
          key={tool.id}
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData(DRAG_TYPE, tool.id);
            event.dataTransfer.effectAllowed = 'move';
            setDrag({ from: index, over: null });
          }}
          onDragOver={(event) => {
            if (drag.from === null) return;
            event.preventDefault();
            if (drag.over !== index) setDrag({ ...drag, over: index });
          }}
          onDrop={(event) => onDrop(event, index)}
          onDragEnd={end}
          className={`flex items-center gap-1 rounded-md border-y-2 pl-0.5 hover:bg-armory-interactive ${dropLine(drag, index)}`}
        >
          <GripVertical size={14} className="shrink-0 cursor-grab text-text-muted" aria-hidden />
          <ToolLabel tool={tool} checked />
          <IconButton
            label={`Move ${tool.label} up`}
            icon={ChevronUp}
            disabled={index === 0}
            onClick={() => move(tool.id, index - 1)}
          />
          <IconButton
            label={`Move ${tool.label} down`}
            icon={ChevronDown}
            disabled={index === tools.length - 1}
            onClick={() => move(tool.id, index + 1)}
          />
        </li>
      ))}
    </ul>
  );
}

function Heading({ children }: { children: string }) {
  return <h3 className="px-2 pb-1 pt-3 text-xs font-medium text-text-secondary">{children}</h3>;
}

function FootActions() {
  const { setHidden, reset } = useQuickLayout.getState();
  const hide = (): void => {
    closeToolsPane();
    setHidden(true);
    const app = useAppStore.getState();
    app.setNotice('Quick tools bar hidden. Bring it back from All tools.', app.activeId);
  };
  return (
    <PanelActions>
      <Button onClick={reset}>Reset</Button>
      <Button onClick={hide}>Hide the bar</Button>
    </PanelActions>
  );
}

/** Esc shuts the panel, like every other panel beside the page. */
function useEscapeToClose(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !isTypingTarget(event.target)) closeToolsPane();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function QuickToolsCustomize() {
  useEscapeToClose();
  const ids = useQuickLayout((layout) => layout.ids);
  const shown = toolsFor(ids);
  const others = CHOOSABLE_TOOLS.filter((tool) => !ids.includes(tool.id));
  const panelRef = useFocusReturn<HTMLDivElement>();

  return (
    <div ref={panelRef} id="quick-tools-customize" className="flex min-h-full flex-1 flex-col">
      <PanelBody actions={<FootActions />}>
        <p className={TYPE.help}>
          Check the tools to keep beside the page. Drag one, or use its arrows, to change the order.
        </p>
        <div className="-mx-2 -mt-3">
          <Heading>On the bar</Heading>
          {shown.length > 0 ? (
            <ShownList tools={shown} />
          ) : (
            <p className={`px-2 py-1 ${TYPE.help}`}>Only Select, for now.</p>
          )}
          {others.length > 0 && <Heading>More tools</Heading>}
          <ul aria-label="More tools" className="flex flex-col">
            {others.map((tool) => (
              <li
                key={tool.id}
                className="flex items-center rounded-md pl-5 hover:bg-armory-interactive"
              >
                <ToolLabel tool={tool} checked={false} />
              </li>
            ))}
          </ul>
        </div>
      </PanelBody>
    </div>
  );
}
