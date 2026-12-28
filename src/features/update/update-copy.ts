/**
 * Every word the updater shows an attorney, in one place. Plain English, no
 * jargon, nothing urgent: an update is a heads-up, never a demand.
 */

import { PRODUCT_NAME } from '@shared/product';
import type { UpdateCheckOutcome, UpdateState } from '@shared/types';
import type { ReleaseState } from './update-store';

/** The triangle's tooltip and accessible name. */
export function badgeLabel(state: ReleaseState): string {
  const name = `${PRODUCT_NAME} ${state.release.version}`;
  const byStatus: Record<ReleaseState['status'], string> = {
    available: `${name} is available`,
    downloading: `Downloading ${name} – ${state.status === 'downloading' ? state.percent : 0}%`,
    ready: `${name} is ready to install`,
    // Not "did not download": a refused update downloaded and was turned away.
    error: `${name} was not installed – click for details`,
  };
  return byStatus[state.status];
}

/** The popover's heading. */
export function popoverTitle(state: ReleaseState): string {
  const name = `${PRODUCT_NAME} ${state.release.version}`;
  if (state.status === 'ready') return `${name} is ready to install`;
  if (state.status === 'error') return `${name} was not installed`;
  return `${name} is available`;
}

export function downloadingLine(percent: number): string {
  return `Downloading ${percent}%`;
}

export const READY_DETAIL = `${PRODUCT_NAME} will close, install the update and open again by itself.`;
export const DOWNLOADING_DETAIL = 'You can keep working while it downloads.';
export const RESTARTING_LINE = `Closing ${PRODUCT_NAME} to install the update…`;

function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}

/** Why "Restart and install" did not restart. */
export function unsavedSentence(fileNames: readonly string[]): string {
  const subject =
    fileNames.length === 1
      ? `${fileNames[0] ?? 'A document'} has unsaved changes.`
      : `${listNames(fileNames)} have unsaved changes.`;
  const object = fileNames.length === 1 ? 'it' : 'them';
  return (
    `${subject} Save ${object} first – ${PRODUCT_NAME} closes to install the update and ` +
    'never restarts over unsaved work.'
  );
}

/** What Help › Check for Updates puts in the status footer. */
export function menuCheckNotice(outcome: UpdateCheckOutcome, state: UpdateState): string {
  if (outcome === 'available' && 'release' in state) {
    return `${PRODUCT_NAME} ${state.release.version} is available – click the yellow triangle in the corner.`;
  }
  const byOutcome: Record<UpdateCheckOutcome, string> = {
    'up-to-date': `${PRODUCT_NAME} is up to date`,
    available: `A new version of ${PRODUCT_NAME} is available`,
    failed: `Could not check for updates right now – ${PRODUCT_NAME} will try again later.`,
    inactive: `This copy of ${PRODUCT_NAME} does not update itself.`,
  };
  return byOutcome[outcome];
}

export const CHECKING_NOTICE = 'Checking for updates…';
