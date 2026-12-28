/**
 * Combine Files — Acrobat's flow, in the dock. A list of the files that will
 * become one PDF, top to bottom, with the order under the attorney's thumb
 * (drag a row, or use the arrows). Nothing on disk is changed: the result opens
 * as a new unsaved tab and the receipt says exactly what it contains.
 *
 * The list lives in `combine-store.ts` rather than in this component, because
 * Explorer's "Combine in Legion PDF" fills it before this panel is on screen.
 */

import { platformWords } from '@shared/platform';
import { countOf } from '@shared/plural';
import { useState } from 'react';
import {
  BUTTON,
  CheckRow,
  FIT_ITEM,
  FIT_ROW,
  PanelActions,
  PanelBody,
  PanelText,
  TYPE,
} from '@renderer/components/panel';
import { useShallow } from 'zustand/react/shallow';
import { addFilesFromDialog, addOpenDocuments, runCombine, saveCombined } from './combine-actions';
import { useAppStore } from '@renderer/app/store';
import { isStillUnsaved, type CombineEntry } from './combine-list';
import { CombineRow } from './combine-row';
import { CombineStatus } from './combine-status';
import { useCombineStore } from './combine-store';

const OUTLINE_BUTTON = BUTTON.secondary;

/** Which row is being dragged, and which row it would land in front of. */
interface DragState {
  from: number | null;
  before: number | null;
}

const NO_DRAG: DragState = { from: null, before: null };

function EmptyList() {
  return (
    <p className={`rounded-md border border-dashed border-armory-border p-3 ${TYPE.body}`}>
      No files yet. Add them below{platformWords().combineFromFiles}.
    </p>
  );
}

interface PendingListProps {
  entries: readonly CombineEntry[];
  drag: DragState;
  onDrag(next: DragState): void;
  onDrop(beforeIndex: number): void;
}

function PendingList({ entries, drag, onDrag, onDrop }: PendingListProps) {
  if (entries.length === 0) return <EmptyList />;
  const store = useCombineStore.getState;

  return (
    <ol className="flex flex-col gap-1">
      {entries.map((entry, index) => (
        <CombineRow
          key={entry.key}
          entry={entry}
          position={index + 1}
          dragging={drag.from === index}
          dropTarget={drag.before === index}
          onDragStart={() => onDrag({ from: index, before: null })}
          onDragEnd={() => onDrag(NO_DRAG)}
          onDragOver={() => onDrag({ from: drag.from, before: index })}
          onDrop={() => onDrop(index)}
          onNudge={(direction) => store().nudge(index, direction)}
          onRemove={() => store().remove(entry.key)}
        />
      ))}
      {/* The tail drop zone: without it the last position is unreachable. */}
      <li
        aria-hidden
        onDragOver={(event) => {
          event.preventDefault();
          onDrag({ from: drag.from, before: entries.length });
        }}
        onDrop={(event) => {
          event.preventDefault();
          onDrop(entries.length);
        }}
        className={`h-3 rounded ${drag.before === entries.length ? 'bg-brand-400' : ''}`}
      />
    </ol>
  );
}

/** On by default: California courts want each electronic exhibit bookmarked. */
function BookmarkOption() {
  const on = useCombineStore((state) => state.bookmarkEachFile);
  return (
    <CheckRow
      label="Add a bookmark for each file"
      hint="Named after the file, at its first page – what Cal. Rules of Court, rule 3.1110(f) asks for with electronic exhibits."
      checked={on}
      onChange={(checked) => useCombineStore.getState().setBookmarkEachFile(checked)}
    />
  );
}

function AddButtons() {
  return (
    <div className={FIT_ROW}>
      <button
        type="button"
        onClick={() => void addFilesFromDialog()}
        className={`${OUTLINE_BUTTON} ${FIT_ITEM[2]}`}
      >
        Add files…
      </button>
      <button
        type="button"
        onClick={addOpenDocuments}
        className={`${OUTLINE_BUTTON} ${FIT_ITEM[2]}`}
      >
        Add open documents
      </button>
    </div>
  );
}

interface ControlsProps {
  count: number;
  busy: boolean;
  onCombine(): void;
  onClear(): void;
}

/** The action bar's buttons: Combine first, filling the row, then Start over. */
function Controls({ count, busy, onCombine, onClear }: ControlsProps) {
  return (
    <>
      <button
        type="button"
        disabled={busy || count < 2}
        onClick={onCombine}
        className={BUTTON.primary}
      >
        {count < 2 ? 'Combine files' : `Combine ${countOf(count, 'file')}`}
      </button>
      {count > 0 && (
        <button type="button" onClick={onClear} className={OUTLINE_BUTTON}>
          Start over
        </button>
      )}
    </>
  );
}

/** The slice the panel draws. */
function useCombineView() {
  return useCombineStore(
    useShallow((state) => ({
      entries: state.entries,
      busy: state.busy,
      progress: state.progress,
      receipt: state.receipt,
      notice: state.notice,
      error: state.error,
    }))
  );
}

export function CombinePanel() {
  const { entries, busy, progress, receipt, notice, error } = useCombineView();
  const unsaved = useAppStore((state) => isStillUnsaved(state.sessions, receipt?.docId));
  const [drag, setDrag] = useState<DragState>(NO_DRAG);

  const drop = (beforeIndex: number): void => {
    if (drag.from !== null) useCombineStore.getState().dropBefore(drag.from, beforeIndex);
    setDrag(NO_DRAG);
  };

  const status = (
    <CombineStatus
      busy={busy}
      progress={progress}
      receipt={receipt}
      unsaved={unsaved}
      notice={notice}
      error={error}
      onSave={(docId) => void saveCombined(docId)}
      onDismiss={() => useCombineStore.getState().dismiss()}
    />
  );
  return (
    <PanelBody
      actions={
        <PanelActions status={status}>
          <Controls
            count={entries.length}
            busy={busy !== null}
            onCombine={() => void runCombine()}
            onClear={() => useCombineStore.getState().clear()}
          />
        </PanelActions>
      }
    >
      <PanelText>
        Files are combined top to bottom into one new PDF. Word documents and images are turned into
        PDF pages on the way in. Nothing here is changed on disk.
      </PanelText>
      <PendingList entries={entries} drag={drag} onDrag={setDrag} onDrop={drop} />
      <AddButtons />
      <BookmarkOption />
    </PanelBody>
  );
}
