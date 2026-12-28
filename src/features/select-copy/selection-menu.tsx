/**
 * The menu over a selection: Copy, Copy with cite, Highlight, Comment, Redact.
 * One row apiece, no submenus — this appears under the cursor while the
 * attorney is reading, and anything bigger covers the page.
 *
 * It reads the selection itself rather than being handed one, so the viewer
 * lane's slot only has to say WHERE the click was. The cite is computed while
 * the menu is open and shown on its row, so nobody pastes "(5:10-15)" into a
 * brief without having seen it first – and when no printed page number could be
 * confirmed the cite itself says it counts PDF pages.
 */

import { Copy, Highlighter, MessageSquarePlus, Pencil, Quote, SquareSlash } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { useActiveSession } from '../../app/store';
import {
  documentSelection,
  pinSelection,
  showHeldSelection,
} from '../../components/viewer/selection-model';
import { CitePrefixEditor } from './cite-prefix-editor';
import type { PrefixTarget } from './cite-prefix';
import { sayCopied, useCopyShortcut } from './copied-notice';
import { usePassageShown } from './use-passage-shown';
import { useCitePrefix } from './use-cite-prefix';
import { useSelectCopyEngine } from './use-select-copy-engine';
import { useSelectionPayload } from './use-selection-payload';
import type { SelectCopyEngineHandle, SelectionPayload } from './engine';
import { UNREADABLE, citeHint, copyHint, menuSource, readingLine } from './menu-hints';
import { MenuRow, NoticeRow, PendingRow } from './selection-menu-rows';
import {
  commentHint,
  commentOnSelection,
  copySelection,
  copySelectionWithCite,
  highlightSelection,
  liveActionDeps,
  marksRefusal,
  redactSelection,
} from './menu-actions';
import type { SelectionActionDeps } from './menu-actions';

export interface SelectionMenuProps {
  /** Client coordinates of the right-click; the menu keeps itself on screen. */
  x: number;
  y: number;
  onClose?: () => void;
  /** Overrides for the slot and for tests. All default to the live wiring. */
  engine?: SelectCopyEngineHandle | null;
  deps?: SelectionActionDeps;
  target?: PrefixTarget;
  /** The selection to act on. Defaults to whatever is selected right now. */
  selection?: unknown;
}

/** Wide enough for a cite with its source label, and a sentence of caution, to wrap in two lines. */
const MENU_WIDTH = 288;
const MENU_HEIGHT = 320;

const SHELL =
  'fixed z-50 flex flex-col gap-0.5 rounded-md border border-armory-border ' +
  'bg-armory-elevated p-1 shadow-glow';

const PENCIL =
  'mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-muted ' +
  'hover:bg-armory-interactive hover:text-text-primary';

function clamp(value: number, size: number, limit: number): number {
  return Math.max(8, Math.min(value, limit - size - 8));
}

function targetFor(
  override: PrefixTarget | undefined,
  session: { id: string; filePath: string | null } | null
): PrefixTarget | null {
  if (override !== undefined) return override;
  return session === null ? null : { docId: session.id, filePath: session.filePath };
}

interface ItemsProps {
  payload: SelectionPayload | null | undefined;
  actions: SelectionActionDeps;
  onEditPrefix: () => void;
  run: (action: (payload: SelectionPayload) => unknown) => void;
}

function CopyRows({ payload, actions, onEditPrefix, run }: ItemsProps) {
  const ready = payload !== undefined && payload !== null;
  const cite = citeHint(payload);
  return (
    <>
      <MenuRow
        icon={Copy}
        label="Copy"
        note={copyHint(payload)}
        disabled={!ready}
        onSelect={() =>
          run(async (current) => {
            await copySelection(current, actions);
            sayCopied(current);
          })
        }
      />
      <MenuRow
        icon={Quote}
        label="Copy with cite"
        cite={cite.cite}
        note={cite.note}
        disabled={!ready || payload.cite === null}
        onSelect={() =>
          run(async (current) => {
            await copySelectionWithCite(current, actions);
            sayCopied(current, true);
          })
        }
      >
        <button
          type="button"
          onClick={onEditPrefix}
          aria-label="Edit the cite prefix for this document"
          title="Edit the cite prefix for this document"
          className={PENCIL}
        >
          <Pencil size={12} aria-hidden />
        </button>
      </MenuRow>
    </>
  );
}

function MarkRows({ payload, actions, run }: Omit<ItemsProps, 'onEditPrefix'>) {
  const ready = payload !== undefined && payload !== null;
  // Said once, in a sentence, above the three rows it turns off.
  const refusal = ready ? marksRefusal(payload) : null;
  const comment = ready ? commentHint(payload) : null;
  const off = !ready || refusal !== null;
  return (
    <>
      {refusal !== null && <NoticeRow line={refusal} tone="plain" />}
      <MenuRow
        icon={Highlighter}
        label="Highlight"
        disabled={off}
        onSelect={() => run((current) => highlightSelection(current, actions))}
      />
      <MenuRow
        icon={MessageSquarePlus}
        label="Comment"
        note={comment}
        disabled={off || comment !== null}
        onSelect={() => run((current) => commentOnSelection(current, actions))}
      />
      <MenuRow
        icon={SquareSlash}
        label="Redact"
        disabled={off}
        onSelect={() => run((current) => redactSelection(current, actions))}
      />
    </>
  );
}

/** A press on the menu must not take the selection away – except in the prefix box, which needs its caret. */
function keepSelection(event: ReactMouseEvent): void {
  if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
}

/** Everything the menu knows: what it acts on, what the engine made of it, and the cite prefix. */
function useMenuState(props: SelectionMenuProps) {
  const { engine, target, selection } = props;
  const session = useActiveSession();
  const liveEngine = useSelectCopyEngine();
  const active = engine === undefined ? liveEngine : engine;
  const docId = target?.docId ?? session?.id ?? null;
  // Fixed when the menu opens: see menuSource.
  const [source] = useState(() => menuSource(selection, documentSelection(docId), liveSelection()));
  const prefix = useCitePrefix(targetFor(target, session), active);
  const reading = useSelectionPayload(active, source, prefix.value);
  const isEditing = prefix.editing;

  // The viewer keeps the passage selected while the prefix box has the caret.
  useEffect(() => pinSelection(), []);
  useEffect(() => {
    if (!isEditing) showHeldSelection();
  }, [isEditing]);

  return { prefix, reading };
}

function liveSelection(): Selection | null {
  return typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null;
}

export function SelectionMenu(props: SelectionMenuProps) {
  const { x, y, onClose, deps } = props;
  const { prefix, reading } = useMenuState(props);
  const { payload, progress, failed } = reading;
  useCopyShortcut(payload, onClose);
  usePassageShown(payload, prefix.editing);
  const actions = deps ?? liveActionDeps();

  const run = (action: (payload: SelectionPayload) => unknown): void => {
    if (payload === undefined || payload === null) return;
    void Promise.resolve()
      .then(() => action(payload))
      .catch((error: unknown) => actions.report(payload.docId, error))
      .finally(() => onClose?.());
  };
  const rows = { payload, actions, run };

  return (
    <div
      role="menu"
      aria-label="Selection actions"
      onMouseDown={keepSelection}
      style={{
        left: clamp(x, MENU_WIDTH, globalThis.innerWidth ?? MENU_WIDTH * 2),
        top: clamp(y, MENU_HEIGHT, globalThis.innerHeight ?? MENU_HEIGHT * 2),
        width: MENU_WIDTH,
      }}
      className={SHELL}
    >
      {payload === undefined && <PendingRow line={readingLine(progress)} />}
      {failed && <NoticeRow line={UNREADABLE} />}
      <CopyRows {...rows} onEditPrefix={prefix.beginEditing} />
      <MarkRows {...rows} />
      {prefix.editing && (
        <CitePrefixEditor value={prefix.value} onCommit={prefix.commit} onCancel={prefix.cancel} />
      )}
    </div>
  );
}
