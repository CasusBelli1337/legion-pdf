/**
 * The self-updater's renderer surface: the footer's warning triangle and the
 * Help › Check for Updates action. The main-process half is
 * electron/services/updater/; docs/references/updates.md explains both.
 */

export { UpdateBadge } from './update-badge';
export { checkForUpdatesFromMenu } from './update-actions';
export { useUpdateStore, hasRelease } from './update-store';
