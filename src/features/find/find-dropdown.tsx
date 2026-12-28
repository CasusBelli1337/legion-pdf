/**
 * The list under the find box: the tools whose names match, each with its
 * shortcut, then the search of this document's text. It floats just below the
 * box – small and anchored, so the pages never move when it opens – and is
 * drawn at the top of the window because the toolbar row clips what overflows
 * it. The keyboard stays in the box; the rows only answer the mouse.
 */

import { keyLabel } from '@shared/platform';
import { useLayoutEffect, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ariaKeyshortcuts } from '../../app/shortcuts';
import { LIST_ID, optionId, type BoxOption } from './box-options';

const WIDTH = 368;
const EDGE = 8;
const EMPTY_ROW = 'px-2 pb-2 text-xs text-text-muted';

interface DropdownProps {
  anchorRef: RefObject<HTMLElement | null>;
  query: string;
  options: readonly BoxOption[];
  highlight: number;
  textRow: { title: string; hint: string };
  onHighlight(index: number): void;
  onChoose(index: number): void;
}

interface RowProps {
  index: number;
  icon: LucideIcon;
  title: string;
  hint: string;
  shortcut?: string;
  enabled: boolean;
  isHot: boolean;
  onHighlight(index: number): void;
  onChoose(index: number): void;
}

function Row({ index, icon: Icon, title, hint, shortcut, enabled, isHot, ...on }: RowProps) {
  return (
    <div
      id={optionId(index)}
      role="option"
      aria-selected={isHot}
      aria-disabled={!enabled}
      aria-keyshortcuts={shortcut === undefined ? undefined : ariaKeyshortcuts(shortcut)}
      // The box keeps the keyboard: a press here must not blur it first.
      onMouseDown={(event) => event.preventDefault()}
      onMouseEnter={() => enabled && on.onHighlight(index)}
      onClick={() => enabled && on.onChoose(index)}
      className={`flex h-11 items-center gap-2.5 rounded-md px-2 ${
        enabled ? 'cursor-pointer' : 'cursor-not-allowed opacity-(--opacity-disabled)'
      } ${isHot ? 'bg-armory-interactive' : ''}`}
    >
      <Icon size={16} className="shrink-0 text-brand-400" aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-ui text-text-primary">{title}</span>
        <span className="truncate text-[11px] text-text-muted">{hint}</span>
      </span>
      {shortcut !== undefined && (
        <kbd className="shrink-0 rounded border border-armory-border bg-armory-base px-1.5 py-0.5 font-mono text-[10px] text-text-secondary">
          {keyLabel(shortcut)}
        </kbd>
      )}
    </div>
  );
}

/** A labelled run of rows: a screen reader says "Tools" or "In this document" as it enters. */
function Group({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div role="group" aria-labelledby={id}>
      <p id={id} className="px-2 pb-1 pt-2 text-xs font-medium text-text-secondary">
        {label}
      </p>
      {children}
    </div>
  );
}

/**
 * Fixed to the box's lower right corner, kept inside the window. The box can
 * move under an open list – the toolbar row scrolls sideways when the window is
 * narrow, and a panel opening reflows it – so the corner is followed, not read once.
 */
function usePlacement(anchorRef: RefObject<HTMLElement | null>) {
  const [place, setPlace] = useState({ top: 0, left: 0 });
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (anchor === null) return;
    const measure = (): void => {
      const box = anchor.getBoundingClientRect();
      const left = Math.max(EDGE, Math.min(box.right - WIDTH, window.innerWidth - WIDTH - EDGE));
      const top = box.bottom + 6;
      setPlace((now) => (now.top === top && now.left === left ? now : { top, left }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener('scroll', measure, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', measure, true);
    };
  }, [anchorRef]);
  return place;
}

function rowFor(option: BoxOption, props: DropdownProps, index: number) {
  const shared = {
    index,
    isHot: index === props.highlight,
    onHighlight: props.onHighlight,
    onChoose: props.onChoose,
  };
  if (option.kind === 'text') {
    return <Row key="text" {...shared} icon={Search} enabled {...props.textRow} />;
  }
  const { tool, enabled } = option;
  const hint = enabled ? tool.hint : 'Open a PDF first';
  return (
    <Row
      key={tool.id}
      {...shared}
      icon={tool.icon}
      title={tool.title}
      hint={hint}
      shortcut={tool.shortcut}
      enabled={enabled}
    />
  );
}

export function FindDropdown(props: DropdownProps) {
  const { options, query } = props;
  const place = usePlacement(props.anchorRef);
  const toolCount = options.filter((option) => option.kind === 'tool').length;
  const textIndex = options.findIndex((option) => option.kind === 'text');
  return createPortal(
    <div
      id={LIST_ID}
      role="listbox"
      aria-label="Tools and text matching what you typed"
      style={{ top: place.top, left: place.left, width: WIDTH }}
      className="fixed z-50 rounded-lg border border-armory-border bg-armory-elevated p-1 shadow-glow-sm"
    >
      <Group id="find-box-group-tools" label="Tools">
        {toolCount === 0 && (
          // An option, so it is read out; disabled, so it is never chosen.
          <p role="option" aria-disabled aria-selected={false} className={EMPTY_ROW}>
            No tool matches "{query.trim()}"
          </p>
        )}
        {options.slice(0, toolCount).map((option, index) => rowFor(option, props, index))}
      </Group>
      {textIndex >= 0 && (
        <Group id="find-box-group-text" label="In this document">
          {rowFor({ kind: 'text' }, props, textIndex)}
        </Group>
      )}
    </div>,
    document.body
  );
}
