/**
 * What the recent-documents list says, and how it says when and where. Pure so
 * the sentences an attorney reads are tested, not eyeballed.
 */

import { plainSentence } from '@shared/plain-error-text';

/** How many entries the home screen shows, however many are kept on disk. */
export const MAX_RECENT_SHOWN = 10;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 24 * 60 * 60 * 1000;

function clock(when: Date): string {
  const hours = when.getHours();
  const minutes = String(when.getMinutes()).padStart(2, '0');
  return `${hours % 12 === 0 ? 12 : hours % 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`;
}

/** Whole calendar days from `when` to `now`, in local time. */
function daysBefore(now: Date, when: Date): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const that = new Date(when.getFullYear(), when.getMonth(), when.getDate()).getTime();
  return Math.round((today - that) / DAY_MS);
}

/** "Today 9:14 AM", "Yesterday", "Dec 11", or "Dec 11, 2025" from another year. */
export function describeOpenedAt(iso: string, now: Date = new Date()): string {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return '';
  const days = daysBefore(now, when);
  if (days === 0) return `Today ${clock(when)}`;
  if (days === 1) return 'Yesterday';
  const date = `${MONTHS[when.getMonth()] ?? ''} ${when.getDate()}`;
  return when.getFullYear() === now.getFullYear() ? date : `${date}, ${when.getFullYear()}`;
}

/** The folder a file sits in, for the tooltip – Windows or POSIX separators. */
export function folderOf(filePath: string): string {
  const cut = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'));
  return cut <= 0 ? filePath : filePath.slice(0, cut);
}

/** That folder by its own name: what tells two files called "Motion.pdf" apart in the list. */
export function folderNameOf(filePath: string): string {
  const folder = folderOf(filePath);
  if (folder === filePath) return '';
  return folder.split(/[\\/]/).pop() ?? '';
}

/** Said out loud, never silently: the file is gone AND it left the list. */
export function missingFileNotice(fileName: string): string {
  return `${plainSentence('notFound', { filePath: fileName })} It has been taken off this list.`;
}
