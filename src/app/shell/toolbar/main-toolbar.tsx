/**
 * The app's one chrome row, laid out the way Acrobat lays out its own: file
 * actions, then the labelled entries an attorney looks for by name (All tools,
 * Edit, Convert, E-signatures), undo and redo, and on the right the one box that
 * finds both text and tools. It spans the window and is the same row with or
 * without a document, so nothing jumps when the first PDF opens. Page and zoom
 * controls live at the foot of the right strip, beside the pages they move.
 */

import { Columns2, Grip, Redo2, Undo2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { FindBox } from '../../../features/find';
import { useUndoState } from '../../../features/undo';
import { useActiveSession, useAppStore } from '../../store';
import { toggleTool } from '../../tool-actions';
import { shortcutProps, tipProps, type ShortcutProps } from '../../shortcuts';
import { catalogEntry, toolShortTitle, withShortcut } from '../../tool-catalog';
import { TOO_LARGE_TO_UNDO, redoActive, undoActive } from '../../undo-actions';
import { toggleAllTools, useIsToolsPaneOpen } from '../layout-store';
import { BusyIndicator } from './busy-indicator';
import { EditTextButton } from './edit-text-button';
import { FileActions } from './file-actions';
import { TRAILING_ATTRIBUTE, revealFocused } from './reveal-focus';
import { ThemeToggle } from './theme-toggle';
import {
  TOOLBAR_BUTTON,
  TOOLBAR_DIVIDER,
  TOOLBAR_LABELLED,
  TOOLBAR_PRESSED,
  TOOLBAR_ROW,
  TOOLBAR_TRAILING,
} from './toolbar-classes';

interface LabelledProps {
  label: string;
  /** The full name, for a screen reader, when `label` is the short one. */
  name?: string;
  tip: ShortcutProps;
  icon: LucideIcon;
  pressed: boolean;
  disabled?: boolean;
  onClick(): void;
}

function Labelled({ label, name, tip, icon: Icon, pressed, disabled, onClick }: LabelledProps) {
  return (
    <button
      type="button"
      className={`${TOOLBAR_LABELLED} ${pressed ? TOOLBAR_PRESSED : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      aria-label={name}
      {...tip}
      data-toolbar-entry={label}
    >
      <Icon size={15} aria-hidden />
      {label}
    </button>
  );
}

/**
 * A toolbar entry for an All tools job: its short name on the button, its full
 * name and what it does in the tooltip – the catalog's words, never others.
 */
function JobEntry({ id, pressed, disabled }: { id: string; pressed: boolean; disabled: boolean }) {
  const tool = catalogEntry(id);
  return (
    <Labelled
      label={toolShortTitle(id)}
      name={tool.title}
      tip={withShortcut(`${tool.title} – ${tool.hint}`, id)}
      icon={tool.icon}
      pressed={pressed}
      disabled={disabled}
      onClick={() => toggleTool(id)}
    />
  );
}

/** All tools, Edit, Convert, E-signatures – Acrobat's order, each tool by its own name. */
function NamedEntries() {
  const hasDocument = useActiveSession() !== null;
  const isPaneOpen = useIsToolsPaneOpen();
  const activeToolId = useAppStore((state) => state.activeToolId);
  return (
    <>
      <Labelled
        label="All tools"
        tip={tipProps('All tools – every tool, by name')}
        icon={Grip}
        pressed={isPaneOpen && activeToolId === null}
        onClick={toggleAllTools}
      />
      <EditTextButton />
      <JobEntry id="export" pressed={activeToolId === 'export'} disabled={!hasDocument} />
      <JobEntry id="esign" pressed={activeToolId === 'esign'} disabled={!hasDocument} />
    </>
  );
}

/**
 * Undo/Redo for the document itself – a way back from any change to the PDF.
 * The enabled state comes from the main-process history, refreshed whenever an
 * operation swaps the session in, so the buttons never claim a step that is
 * not there.
 */
function HistoryGroup() {
  const { canUndo, canRedo, lostMark } = useUndoState();
  const isCutShort = !canUndo && lostMark !== undefined;
  return (
    <>
      <button
        type="button"
        className={TOOLBAR_BUTTON}
        onClick={() => void undoActive()}
        disabled={!canUndo}
        aria-label="Undo the last change"
        {...(isCutShort
          ? tipProps(TOO_LARGE_TO_UNDO)
          : shortcutProps('Undo the last change', 'Ctrl+Z'))}
      >
        <Undo2 size={15} aria-hidden />
      </button>
      <button
        type="button"
        className={TOOLBAR_BUTTON}
        onClick={() => void redoActive()}
        disabled={!canRedo}
        aria-label="Redo the change"
        {...shortcutProps('Redo the change', 'Ctrl+Y')}
      >
        <Redo2 size={15} aria-hidden />
      </button>
    </>
  );
}

function TrailingGroup() {
  const hasDocument = useActiveSession() !== null;
  const isSplitOpen = useAppStore((state) => state.isSplitOpen);
  const toggleSplit = useAppStore((state) => state.toggleSplit);
  return (
    <div className={TOOLBAR_TRAILING} {...{ [TRAILING_ATTRIBUTE]: '' }}>
      <BusyIndicator />
      <FindBox />
      <button
        type="button"
        className={`${TOOLBAR_BUTTON} ${isSplitOpen ? TOOLBAR_PRESSED : ''}`}
        onClick={toggleSplit}
        disabled={!hasDocument}
        aria-label="Side by side"
        aria-pressed={isSplitOpen}
        {...shortcutProps('Side by side – read another open document beside this one', 'Ctrl+\\')}
      >
        <Columns2 size={15} aria-hidden />
      </button>
      <ThemeToggle />
    </div>
  );
}

export function MainToolbar() {
  return (
    <div className={TOOLBAR_ROW} onFocus={revealFocused}>
      <FileActions />
      <span className={TOOLBAR_DIVIDER} />
      <NamedEntries />
      <span className={TOOLBAR_DIVIDER} />
      <HistoryGroup />
      <TrailingGroup />
    </div>
  );
}
