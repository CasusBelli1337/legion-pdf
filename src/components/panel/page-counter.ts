import type { ProgressEvent } from '@shared/types';

/** "Page 12 / 65" from a progress event; nothing while it has not counted yet. */
export function pageCounter(progress: ProgressEvent | null): string {
  if (progress === null || progress.total <= 0) return '';
  return `Page ${progress.current.toLocaleString('en-US')} / ${progress.total.toLocaleString('en-US')}`;
}
