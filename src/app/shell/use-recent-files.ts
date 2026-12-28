/**
 * The recently-opened list the main process has been keeping all along (F-2:
 * `file:recent` persisted correctly but nothing ever showed it). Read once when
 * the home screen appears, which is the only time it is on screen.
 */

import { useCallback, useEffect, useState } from 'react';
import type { RecentFile } from '@shared/types';
import { MAX_RECENT_SHOWN } from './recent-copy';

export interface RecentFilesState {
  files: RecentFile[];
  /** Empties the list on disk as well – the "Clear recent files" button. */
  clear(): void;
  /**
   * Drops one entry – gone from disk, or removed by hand – here AND in the
   * main process, so it does not come back on the next launch.
   */
  forget(filePath: string): void;
  /**
   * Re-reads the list from the main process, which drops a file itself when it
   * has really gone (`file:open`, not found) and keeps one that was only busy.
   */
  reload(): Promise<RecentFile[]>;
}

export function useRecentFiles(): RecentFilesState {
  const [files, setFiles] = useState<RecentFile[]>([]);

  useEffect(() => {
    let cancelled = false;
    window.librarius.file
      .recent()
      .then((list) => {
        if (!cancelled) setFiles(list.slice(0, MAX_RECENT_SHOWN));
      })
      .catch(() => {
        // A list that cannot be read is an empty list, never a broken screen.
        if (!cancelled) setFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const clear = useCallback(() => {
    setFiles([]);
    void window.librarius.file.recentClear().catch(() => undefined);
  }, []);

  const forget = useCallback((filePath: string) => {
    setFiles((current) => current.filter((item) => item.filePath !== filePath));
    void window.librarius.file.recentForget(filePath).catch(() => undefined);
  }, []);

  const reload = useCallback(async () => {
    const list = await window.librarius.file.recent().catch((): RecentFile[] => []);
    setFiles(list.slice(0, MAX_RECENT_SHOWN));
    return list;
  }, []);

  return { files, clear, forget, reload };
}
