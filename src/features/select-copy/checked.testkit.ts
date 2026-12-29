/** TEST SUPPORT ONLY. Main checked every page and found no text that nobody can see. */

import { vi } from 'vitest';
import type { UnseenPage } from '@shared/unseen-text';

export function everyPageChecked(): void {
  const unseenText = async (_docId: string, pages: number[] = []): Promise<UnseenPage[]> =>
    pages.map((page) => ({ page, boxes: [], unreadable: false, doubtful: [] }));
  vi.stubGlobal('window', { librarius: { ops: { unseenText } } });
}
