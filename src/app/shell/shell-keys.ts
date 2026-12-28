/** The keys the window itself answers, whatever is on screen. */

import { isCommandKey, isShortcut, type KeyPress } from '@renderer/lib/keys';

export type ShellKeyAction = 'open' | 'put-tool-away' | 'side-panel';

export function shellKeyAction(event: KeyPress): ShellKeyAction | null {
  if (isCommandKey(event, 'o')) return 'open';
  if (isShortcut(event, 'Escape')) return 'put-tool-away';
  // Acrobat's key for the side panel. Alt+F4 is Windows' key for closing the app.
  if (isShortcut(event, 'F4')) return 'side-panel';
  return null;
}
