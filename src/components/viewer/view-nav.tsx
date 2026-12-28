/**
 * Page and zoom controls, stacked for the foot of the right-hand strip: the
 * page box with type-to-jump, previous and next, the two fit presets, and zoom.
 * Portalled into the strip's slot (see view-nav-slot.ts), so they stay beside
 * the pages whichever side panels are open.
 */

import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Maximize,
  MoveHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { TOOLBAR_BUTTON } from '../../app/shell/toolbar';
import { shortcutProps } from '../../app/shortcuts';
import { NumberField } from './toolbar-controls';
import type { FitMode } from './tab-view-state';
import { usePageFieldRequest, VIEW_SHORTCUTS } from './view-commands';
import { useViewNavSlot } from './view-nav-slot';

export interface ViewNavProps {
  currentPage: number;
  pageCount: number;
  fitMode: FitMode;
  showHarness: boolean;
  onGoToPage(page: number): void;
  onZoomBy(factor: number): void;
  onFit(mode: FitMode): void;
  onToggleHarness(): void;
}

const ZOOM_STEP = 1.25;
const PRESSED = 'bg-armory-interactive text-brand-400';

interface NavButtonProps {
  label: string;
  /** Tooltip; the label when omitted. */
  title?: string;
  /** The View menu's key, said after the tooltip and as `aria-keyshortcuts`. */
  shortcut?: string;
  icon: LucideIcon;
  onClick(): void;
  disabled?: boolean;
  pressed?: boolean;
}

function NavButton({ label, title, shortcut, icon: Icon, ...rest }: NavButtonProps) {
  return (
    <button
      type="button"
      className={`${TOOLBAR_BUTTON} ${rest.pressed === true ? PRESSED : ''}`}
      onClick={rest.onClick}
      disabled={rest.disabled}
      aria-label={label}
      aria-pressed={rest.pressed}
      {...shortcutProps(title ?? label, shortcut)}
      data-tip-side="left"
    >
      <Icon size={15} aria-hidden />
    </button>
  );
}

function PageGroup({ currentPage, pageCount, onGoToPage }: ViewNavProps) {
  const focusSignal = usePageFieldRequest((state) => state.seq);
  return (
    <>
      <NumberField
        label="Page number"
        tip={shortcutProps('Go to a page', VIEW_SHORTCUTS.goToPage)}
        value={currentPage}
        compact
        focusSignal={focusSignal}
        onCommit={(value) => onGoToPage(Math.min(Math.max(value, 1), pageCount))}
      />
      <span className="font-mono text-[11px] leading-none text-text-muted" aria-label="pages">
        {pageCount}
      </span>
      <NavButton
        label="Previous page"
        title="Previous page – Home goes to the first"
        icon={ChevronUp}
        onClick={() => onGoToPage(currentPage - 1)}
        disabled={currentPage <= 1}
      />
      <NavButton
        label="Next page"
        title="Next page – End goes to the last"
        icon={ChevronDown}
        onClick={() => onGoToPage(currentPage + 1)}
        disabled={currentPage >= pageCount}
      />
    </>
  );
}

function ViewNavBody(props: ViewNavProps) {
  const { fitMode, onFit, onZoomBy } = props;
  return (
    <div className="flex flex-col items-center gap-1 py-2">
      <PageGroup {...props} />
      <span className="my-1 h-px w-6 bg-armory-border" />
      <NavButton
        label="Fit width"
        shortcut={VIEW_SHORTCUTS.fitWidth}
        icon={MoveHorizontal}
        onClick={() => onFit('width')}
        pressed={fitMode === 'width'}
      />
      <NavButton
        label="Fit page"
        shortcut={VIEW_SHORTCUTS.fitPage}
        icon={Maximize}
        onClick={() => onFit('page')}
        pressed={fitMode === 'page'}
      />
      <NavButton
        label="Zoom in"
        shortcut={VIEW_SHORTCUTS.zoomIn}
        icon={ZoomIn}
        onClick={() => onZoomBy(ZOOM_STEP)}
      />
      <NavButton
        label="Zoom out"
        shortcut={VIEW_SHORTCUTS.zoomOut}
        icon={ZoomOut}
        onClick={() => onZoomBy(1 / ZOOM_STEP)}
      />
      {props.showHarness && (
        <NavButton
          label="Coordinate check (development build only)"
          icon={Crosshair}
          onClick={props.onToggleHarness}
        />
      )}
    </div>
  );
}

export function ViewNav(props: ViewNavProps) {
  const slot = useViewNavSlot((state) => state.element);
  if (slot === null) return null;
  return createPortal(<ViewNavBody {...props} />, slot);
}
