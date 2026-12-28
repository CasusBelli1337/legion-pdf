/**
 * The footer line after Cover and retype. It says exactly what left the file:
 * the text under the box, any replacement text that still quoted it (the edit
 * engine's notes), and – when there was no text – that a scanned picture is
 * only covered, because a white box over pixels hides them and removes nothing.
 */

import type { WhiteoutDetail } from '@shared/types';

export function coverReceipt(page: number, detail: WhiteoutDetail): string {
  const covered =
    detail.glyphsRemoved > 0
      ? `Covered an area on page ${page} and removed the text under it from the file.`
      : `Covered an area on page ${page}. No text was under it; if that part is a scanned ` +
        'picture, it is only covered – Redact removes it.';
  return [covered, ...detail.notes, 'Now type over it.'].join(' ');
}
