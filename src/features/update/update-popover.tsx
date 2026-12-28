/**
 * The small card above the warning triangle. Anchored to the footer's corner,
 * never a modal, never over the middle of the document. Every state ends in a
 * way out that changes nothing ("Not now" / "Close").
 */

import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { UpdateRelease } from '@shared/types';
import {
  DOWNLOADING_DETAIL,
  READY_DETAIL,
  RESTARTING_LINE,
  downloadingLine,
  popoverTitle,
  unsavedSentence,
} from './update-copy';
import type { InstallView } from './update-actions';
import {
  openReleasesPage,
  restartAndInstall,
  saveAllThenRestart,
  startDownload,
} from './update-actions';
import type { ReleaseState } from './update-store';

const PRIMARY =
  'rounded-md bg-brand-700 px-3 py-1.5 text-xs font-medium text-text-on-brand transition-colors ' +
  'duration-150 hover:bg-brand-600 disabled:bg-armory-interactive disabled:text-text-muted';
const SECONDARY =
  'rounded-md px-3 py-1.5 text-xs text-text-secondary transition-colors duration-150 ' +
  'hover:bg-armory-interactive hover:text-text-primary';
const LINK =
  'text-xs text-brand-400 underline decoration-dotted underline-offset-2 hover:text-brand-300';

function Notes({ release }: { release: UpdateRelease }) {
  if (release.notes.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-xs text-text-secondary">
      {release.notes.map((line, index) => (
        <li key={index}>{line}</li>
      ))}
    </ul>
  );
}

function Progress({ percent }: { percent: number }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-text-primary" data-update-progress>
        {downloadingLine(percent)}
      </p>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-armory-interactive">
        <div
          className="h-full rounded-full bg-brand-600 transition-[width] duration-150"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-xs text-text-muted">{DOWNLOADING_DETAIL}</p>
    </div>
  );
}

function Warning({ children }: { children: string }) {
  return (
    <p className="flex gap-2 rounded-md border border-armory-border bg-armory-surface p-2 text-xs text-text-primary">
      <TriangleAlert size={14} className="mt-0.5 shrink-0 text-status-maintenance" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

function ReleasesLink() {
  return (
    <button type="button" className={LINK} onClick={openReleasesPage}>
      Open the releases page to download it yourself
    </button>
  );
}

interface BodyProps {
  state: ReleaseState;
  view: InstallView;
}

interface ActionProps extends BodyProps {
  run(action: () => Promise<InstallView>): void;
}

/** Each state's middle: what is happening, in a sentence. */
function Body({ state, view }: BodyProps) {
  if (view.kind === 'restarting')
    return <p className="text-xs text-text-primary">{RESTARTING_LINE}</p>;
  if (view.kind === 'unsaved') return <Warning>{unsavedSentence(view.fileNames)}</Warning>;
  if (view.kind === 'failed') return <Warning>{view.message}</Warning>;
  if (state.status === 'downloading') return <Progress percent={state.percent} />;
  if (state.status === 'ready')
    return <p className="text-xs text-text-secondary">{READY_DETAIL}</p>;
  if (state.status === 'error') return <Warning>{state.message}</Warning>;
  return <Notes release={state.release} />;
}

/** How long the warning stands before its button can be pressed. */
export const SAVE_ALL_ARMS_AFTER_MS = 900;

/**
 * "Save all and restart" appears exactly where "Restart and install" was, so
 * the second half of a double-click landed on it and the documents were saved
 * and the app restarted before the warning could be read (seen in the Windows
 * proof, 2026-12-27). It takes no press until the warning has been on screen
 * for a moment.
 */
function SaveAllButton({ onPress }: { onPress(): void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), SAVE_ALL_ARMS_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <button type="button" className={PRIMARY} disabled={!armed} onClick={onPress}>
      Save all and restart
    </button>
  );
}

/** The one thing to do next; nothing while a download or restart is under way. */
function PrimaryAction({ state, view, run }: ActionProps) {
  if (view.kind === 'restarting' || state.status === 'downloading') return null;
  if (view.kind === 'unsaved') {
    return <SaveAllButton onPress={() => run(saveAllThenRestart)} />;
  }
  if (state.status === 'ready') {
    return (
      <button type="button" className={PRIMARY} onClick={() => run(restartAndInstall)}>
        Restart and install
      </button>
    );
  }
  return (
    <button type="button" className={PRIMARY} onClick={startDownload}>
      {state.status === 'error' ? 'Try again' : 'Update now'}
    </button>
  );
}

interface UpdatePopoverProps {
  state: ReleaseState;
  onClose(): void;
}

export function UpdatePopover({ state, onClose }: UpdatePopoverProps) {
  const [view, setView] = useState<InstallView>({ kind: 'none' });
  // On a Mac the refusal of an update arrives after the restart was promised: the state's error is
  // then the news, and "Closing Legion PDF" would stay on screen for good.
  if (view.kind === 'restarting' && state.status === 'error') setView({ kind: 'none' });
  const run = (action: () => Promise<InstallView>): void => {
    void action().then(setView);
  };
  const showLink = state.status === 'error' || view.kind === 'failed';
  return (
    <div
      role="dialog"
      aria-label={popoverTitle(state)}
      data-update-popover
      className="absolute right-0 bottom-full z-50 mb-2 w-80 space-y-3 rounded-lg border border-armory-border-strong bg-armory-elevated p-3 shadow-glow"
    >
      <p className="text-sm font-medium text-text-primary">{popoverTitle(state)}</p>
      <Body state={state} view={view} />
      {showLink && <ReleasesLink />}
      <div className="flex justify-end gap-2">
        <button type="button" className={SECONDARY} onClick={onClose}>
          {state.status === 'downloading' ? 'Close' : 'Not now'}
        </button>
        <PrimaryAction state={state} view={view} run={run} />
      </div>
    </div>
  );
}
