/**
 * What the home screen offers: the three ways in (open, combine, create) and
 * the jobs a litigator most often opens the app to do. Config over code – a
 * new job is a new entry here.
 */

import { keyLabel } from '@shared/platform';
import type { LucideIcon } from 'lucide-react';
import { Combine, FilePlus2, FolderOpen } from 'lucide-react';
import { combineFiles, createPdfFromFiles, openDialog } from '../document-actions';
import { useAppStore } from '../store';
import { openStamps } from '../tool-actions';
import { catalogEntry } from '../tool-catalog';

export interface HomeStart {
  id: string;
  title: string;
  detail: string;
  icon: LucideIcon;
  run(): void;
}

export const HOME_STARTS: readonly HomeStart[] = [
  {
    id: 'open',
    title: 'Open a PDF',
    detail: `${keyLabel('Ctrl+O')}, or drop a file anywhere`,
    icon: FolderOpen,
    run: () => void openDialog(),
  },
  {
    id: 'combine',
    title: 'Combine files',
    detail: 'PDFs and Word files into one',
    icon: Combine,
    run: combineFiles,
  },
  {
    id: 'create',
    title: 'Create a PDF',
    detail: 'From Word, images or a spreadsheet',
    icon: FilePlus2,
    run: () => void createPdfFromFiles(),
  },
];

export interface HomeJob {
  id: string;
  title: string;
  icon: LucideIcon;
  /** Opens the job's tool; only ever called with a document open. */
  openTool(): void;
}

function openPanel(toolId: string): void {
  // Set, not toggled: the panel must end up open whatever was showing before.
  useAppStore.getState().setActiveTool(toolId);
}

/** A common job is an All tools entry, by its name and icon there (`tool-catalog.ts`). */
function job(id: string, openTool: () => void): HomeJob {
  const entry = catalogEntry(id);
  return { id, title: entry.title, icon: entry.icon, openTool };
}

export const HOME_JOBS: readonly HomeJob[] = [
  job('bates', () => openPanel('bates')),
  job('redact', () => openPanel('redact')),
  job('exhibit', () => openStamps('exhibit')),
  job('ocr', () => openPanel('ocr')),
];

export interface JobDeps {
  hasDocument(): boolean;
  /** Asks for a file; resolves once the picker has closed and anything chosen is open. */
  chooseFile(): Promise<void>;
}

const LIVE_DEPS: JobDeps = {
  hasDocument: () => useAppStore.getState().activeId !== null,
  chooseFile: openDialog,
};

/**
 * A job asks for the file first when none is open, then opens its tool – and
 * only if a file did open, so cancelling the picker leaves the home screen as
 * it was rather than opening an empty panel.
 */
export async function startJob(job: Pick<HomeJob, 'openTool'>, deps = LIVE_DEPS): Promise<boolean> {
  if (!deps.hasDocument()) await deps.chooseFile();
  if (!deps.hasDocument()) return false;
  job.openTool();
  return true;
}
