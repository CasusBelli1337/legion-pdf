/** "Recognition complete" may only be shown once the new text can be found and selected. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession, OcrDetectResult } from '@shared/types';
import { useAppStore } from '@renderer/app/store';
import { textOnScreen } from '@renderer/components/viewer';
import { showRecognized } from './use-ocr';

vi.mock('@renderer/components/viewer', () => ({ textOnScreen: vi.fn() }));

const DETECTED: OcrDetectResult = { pageCount: 1, pagesWithText: [1], pagesNeedingOcr: [] };
const session = (bytes: number[]): DocumentSession => ({
  id: 'doc-1',
  filePath: null,
  fileName: 'scan.pdf',
  bytes: new Uint8Array(bytes),
  pageCount: 1,
  dirty: true,
});

afterEach(() => vi.unstubAllGlobals());

describe('showRecognized', () => {
  it('answers only after the new version is on screen, and lets go when the tab is left', async () => {
    const recognized = session([2]);
    vi.stubGlobal('window', {
      librarius: {
        file: { read: async () => recognized },
        ocr: { detect: async () => DETECTED },
      },
    });
    let shown = (): void => undefined;
    vi.mocked(textOnScreen).mockReturnValue(new Promise((resolve) => (shown = resolve)));
    const store = useAppStore.getState();
    store.openSession(session([1]));
    const complete = vi.fn();
    const run = showRecognized('doc-1', store.replaceSession).then(complete);

    await vi.waitFor(() => expect(textOnScreen).toHaveBeenCalled());
    const [bytes, signal] = vi.mocked(textOnScreen).mock.calls[0] ?? [];
    expect(bytes).toBe(recognized.bytes);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(complete).not.toHaveBeenCalled();

    expect(signal?.aborted).toBe(false);
    store.openSession({ ...session([3]), id: 'doc-2' });
    expect(signal?.aborted).toBe(true);

    shown();
    await run;
    expect(complete).toHaveBeenCalledExactlyOnceWith(DETECTED);
  });
});
