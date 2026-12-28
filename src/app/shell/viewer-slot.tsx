/**
 * Center stage: the drop target and the home screen around the viewer itself,
 * and the choice between one viewer and the side-by-side pair.
 *
 * A PDF can be dropped anywhere in the window, not only here. Left alone,
 * Chromium answers a file dropped on the toolbar or a side pane by navigating
 * the whole window to that file, which would throw away the open documents.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { PdfViewer, SplitView, ViewerNotice } from '../../components/viewer';
import { ViewerStrips } from '../../features/redact/viewer-strips';
import { SignedBanner } from '../../features/signed';
import { useOpening } from '../opening';
import { useActiveSession, useAppStore } from '../store';
import { claimDroppedPdfs } from './dropped-files';
import { HomeScreen } from './home-screen';

interface ViewerSlotProps {
  onOpenPaths(paths: string[]): void;
}

/**
 * Only files from outside light the workspace up. A tab dragged to the
 * reference pane, a quick tool being reordered, or selected text being dragged
 * is not a file to open.
 */
function isFileDrag(transfer: DataTransfer | null): boolean {
  return transfer?.types.includes('Files') === true;
}

/**
 * The dropped PDFs, as paths main has agreed to open. The list is copied out
 * of the event at once (it is emptied when the handler returns); main then
 * checks each file against what was really dropped before its path is usable.
 */
function openDroppedPdfs(files: FileList, open: (paths: string[]) => void): void {
  const pdfs = [...files].filter((file) => file.name.toLowerCase().endsWith('.pdf'));
  if (pdfs.length === 0) return;
  void claimDroppedPdfs(pdfs, (batch) => window.librarius.file.claimDrops(batch)).then(
    ({ paths, notice }) => {
      if (paths.length > 0) open(paths);
      if (notice !== null) useAppStore.getState().setNotice(notice);
    }
  );
}

/** Drops that land outside the centre: opened the same way, never navigated to. */
function useDropAnywhere(onOpenPaths: (paths: string[]) => void): void {
  const latest = useRef(onOpenPaths);
  useEffect(() => {
    latest.current = onOpenPaths;
  });
  useEffect(() => {
    const onDragOver = (event: globalThis.DragEvent): void => {
      if (isFileDrag(event.dataTransfer)) event.preventDefault();
    };
    const onDrop = (event: globalThis.DragEvent): void => {
      // The centre handles its own drops (and marks them handled) first.
      const transfer = event.dataTransfer;
      if (event.defaultPrevented || transfer === null || !isFileDrag(transfer)) return;
      event.preventDefault();
      openDroppedPdfs(transfer.files, (paths) => latest.current(paths));
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
}

export function ViewerSlot({ onOpenPaths }: ViewerSlotProps) {
  const session = useActiveSession();
  const isSplitOpen = useAppStore((state) => state.isSplitOpen);
  const opening = useOpening((state) => state.fileName);
  const [isDragging, setIsDragging] = useState(false);
  useDropAnywhere(onOpenPaths);

  const onDrop = useCallback(
    (event: DragEvent<HTMLElement>) => {
      if (!isFileDrag(event.dataTransfer)) return;
      event.preventDefault();
      setIsDragging(false);
      openDroppedPdfs(event.dataTransfer.files, onOpenPaths);
    },
    [onOpenPaths]
  );

  return (
    <section
      className={`relative flex min-h-0 min-w-0 flex-1 flex-col bg-armory-canvas transition-colors duration-150 ${
        isDragging ? 'ring-2 ring-brand-700 ring-inset' : ''
      }`}
      onDragOver={(event) => {
        if (!isFileDrag(event.dataTransfer)) return;
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={onDrop}
    >
      <ViewerStrips />
      <SignedBanner />
      {session === null ? (
        <div className="flex min-h-0 flex-1">
          {opening === null ? (
            <HomeScreen />
          ) : (
            <ViewerNotice message={`Opening ${opening}…`} isError={false} />
          )}
        </div>
      ) : isSplitOpen ? (
        <SplitView session={session} />
      ) : (
        <PdfViewer key={session.id} session={session} />
      )}
    </section>
  );
}
