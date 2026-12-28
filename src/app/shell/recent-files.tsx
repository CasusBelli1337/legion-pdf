/**
 * The recently-opened documents, on the home screen where an attorney looks for
 * them: name and when, with the folder on hover. Clicking one opens it the same
 * way a drop does; one that is no longer on disk says so and leaves the list
 * rather than sitting there failing. Any row can be taken off by hand, or the
 * whole list cleared – an attorney sharing their screen may not want a
 * matter's file name showing.
 */

import { FileText, History, X } from 'lucide-react';
import { LongName } from '@renderer/components/long-name';
import type { RecentFile } from '@shared/types';
import { openPaths } from '../document-actions';
import { useAppStore } from '../store';
import { describeOpenedAt, folderNameOf, folderOf, missingFileNotice } from './recent-copy';
import { useRecentFiles } from './use-recent-files';

async function openRecent(file: RecentFile, reload: () => Promise<RecentFile[]>): Promise<void> {
  if (await openPaths([file.filePath])) return;
  // A file open in Word or locked by its folder stays listed: the footer
  // already says why it would not open, and it will open once that is fixed.
  const kept = await reload();
  if (kept.some((item) => item.filePath === file.filePath)) return;
  // App-wide: the file that went missing is the one that could NOT be opened,
  // so this belongs to no tab and must outlive a tab switch.
  useAppStore.getState().setError(missingFileNotice(file.fileName), null);
}

interface RecentRowProps {
  file: RecentFile;
  onOpen(): void;
  onRemove(): void;
}

function RecentRow({ file, onOpen, onRemove }: RecentRowProps) {
  return (
    <li className="group/row @container flex items-center rounded-md transition-colors duration-150 hover:bg-armory-interactive">
      <button
        type="button"
        onClick={onOpen}
        title={`${file.fileName}\nIn ${folderOf(file.filePath)}`}
        className="group flex min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2 text-left"
      >
        <FileText
          size={16}
          className="shrink-0 text-text-muted transition-colors duration-150 group-hover:text-brand-400"
          aria-hidden
        />
        <LongName name={file.fileName} place="home" className="flex-1 text-sm text-text-primary" />
        {/* Room only on a large window: which "Motion.pdf" this is, without a hover. */}
        <span className="hidden w-64 shrink-0 truncate text-xs text-text-muted @min-[52rem]:block">
          {folderNameOf(file.filePath)}
        </span>
        <span className="shrink-0 text-xs tabular-nums text-text-muted">
          {describeOpenedAt(file.openedAt)}
        </span>
      </button>
      {/* Hidden until the row is hovered or the button itself has focus, so
          the list reads as a list – but always in the tab order. */}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${file.fileName} from this list`}
        title="Remove from this list"
        className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-muted opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 hover:bg-armory-elevated hover:text-text-primary focus-visible:opacity-100"
      >
        <X size={14} aria-hidden />
      </button>
    </li>
  );
}

function NothingYet() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <History size={22} className="text-text-muted" aria-hidden />
      <p className="text-sm text-text-secondary">Nothing opened yet.</p>
      <p className="text-xs text-text-muted">Documents you open will be listed here.</p>
    </div>
  );
}

export function RecentFiles() {
  const { files, clear, forget, reload } = useRecentFiles();

  return (
    <section aria-label="Recent documents" className="flex min-w-0 flex-col">
      <div className="mb-2 flex h-5 items-center justify-between gap-3">
        <h2 className="text-ui font-semibold text-text-primary">Recent files</h2>
        {files.length > 0 && (
          <button
            type="button"
            onClick={clear}
            className="rounded-md px-2 py-1 text-xs text-text-muted transition-colors duration-150 hover:bg-armory-interactive hover:text-text-primary"
          >
            Clear recent files
          </button>
        )}
      </div>
      {/* Stretched to frame the "nothing yet" message, and on a large window to fill it; elsewhere
          a short list stays its own height. */}
      <div
        className={`flex flex-col rounded-lg border border-armory-border bg-armory-elevated p-1.5 shadow-glow-sm ${
          files.length === 0 ? 'flex-1' : '@min-[94rem]:flex-1'
        }`}
      >
        {files.length === 0 ? (
          <NothingYet />
        ) : (
          <ul>
            {files.map((file) => (
              <RecentRow
                key={file.filePath}
                file={file}
                onOpen={() => void openRecent(file, reload)}
                onRemove={() => forget(file.filePath)}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
