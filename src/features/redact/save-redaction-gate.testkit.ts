/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * What the two save-gate suites share (save-redaction-gate.test.ts and
 * save-redaction-gate-apply.test.ts): the source deposition, the redacted copy
 * the apply path produces, the preload bridge as spies, and the state every
 * test starts from. The `vi.mock` calls stay in each suite, because vi.mock is
 * hoisted only inside the test file that makes it.
 *
 * Both stores import nothing either suite mocks, so importing them statically
 * here is safe; each suite still imports the gate itself after its mocks.
 */

import { vi } from 'vitest';
import type {
  DocumentSession,
  OpResult,
  ProgressEvent,
  RedactVerifyResult,
  RedactionBox,
  SaveResult,
} from '@shared/types';
import { useAppStore } from '@renderer/app/store';
import { useRedactionStore } from './redaction-store';

export const SOURCE_ID = 'doc-1';
export const REDACTED_ID = 'doc-redacted';

const RECEIPT: RedactVerifyResult = {
  verified: true,
  pagesRebuilt: [3],
  instancesDestroyed: 2,
  survivingStrings: [],
  terms: [{ text: 'Social Security', before: 2, remaining: 0, marked: 2 }],
  docId: REDACTED_ID,
};

export const SAVE_RESULT: SaveResult = {
  filePath: 'C:\\Matters\\Deposition (redacted).pdf',
  byteLength: 4096,
  savedAt: '2026-08-19T18:00:00.000Z',
};

function session(overrides: Partial<DocumentSession> = {}): DocumentSession {
  return {
    id: SOURCE_ID,
    filePath: 'C:\\Matters\\Deposition.pdf',
    fileName: 'Deposition.pdf',
    bytes: new Uint8Array([1, 2, 3]),
    pageCount: 4,
    dirty: true,
    revision: 7,
    ...overrides,
  };
}

export function mark(id: string, page: number): RedactionBox {
  return {
    id,
    page,
    rect: { x: 10, y: 20, width: 90, height: 12 },
    sourceMatch: { page, text: 'Social Security', index: 0, quads: [] },
  };
}

/**
 * The parts of `window.librarius` the gate reaches, as spies. `progress.callback`
 * is whatever listener the gate subscribed to `redact:progress`, so a test can
 * push a progress event through it.
 */
export function fakeBridge() {
  const progress: { callback: ((event: ProgressEvent) => void) | null } = { callback: null };
  const stopProgress = vi.fn();
  const file = {
    read: vi.fn(async (docId: string): Promise<DocumentSession> =>
      docId === REDACTED_ID
        ? session({ id: REDACTED_ID, filePath: null, fileName: 'Deposition (redacted).pdf' })
        : session()
    ),
    save: vi.fn(async (): Promise<SaveResult> => SAVE_RESULT),
    saveAs: vi.fn(async (): Promise<SaveResult | null> => SAVE_RESULT),
    close: vi.fn(async (): Promise<void> => undefined),
  };
  const redact = {
    apply: vi.fn(async (): Promise<OpResult<RedactVerifyResult>> => ({
      bytes: new Uint8Array([9, 9, 9]),
      pagesIn: 4,
      pagesOut: 4,
      detail: RECEIPT,
    })),
  };
  const onProgress = vi.fn((channel: string, callback: (event: ProgressEvent) => void) => {
    if (channel === 'redact:progress') progress.callback = callback;
    return stopProgress;
  });
  return { file, redact, onProgress, stopProgress, progress };
}

export function markThis(docId: string, marks: RedactionBox[]): void {
  useRedactionStore.setState({
    docId,
    marks,
    selectedId: null,
    drawing: false,
    reOcr: true,
    run: {
      phase: 'idle',
      sourceDocId: null,
      resultDocId: null,
      progress: null,
      receipt: null,
      error: null,
    },
  });
}

export function openIds(): string[] {
  return useAppStore.getState().sessions.map((item) => item.id);
}

/** Every test starts with only the source open: active, unsaved, and unmarked. */
export function startWithTheSourceOpen(): void {
  markThis(SOURCE_ID, []);
  useAppStore.setState({
    sessions: [session()],
    activeId: SOURCE_ID,
    error: null,
    busy: null,
    notice: null,
  });
}
