/** Save As on the Combine receipt goes through the questions every other save asks. */

import { beforeEach, expect, it, vi } from 'vitest';
import { useAppStore } from '@renderer/app/store';
import { AT_REST } from '@renderer/app/at-rest.testkit';
import { useFormStore } from '@renderer/features/forms/form-store';
import { useRedactionStore } from '@renderer/features/redact/redaction-store';
import type { RedactionGateChoice } from '@renderer/features/redact/redact-consent';
import type { DocumentSession } from '@shared/types';

const askAtSave = vi.fn(async (_marks: number): Promise<RedactionGateChoice> => 'cancel');
vi.mock('@renderer/features/redact/redact-confirm-host', () => ({
  askAtSave: (marks: number) => askAtSave(marks),
  reportRedactProgress: vi.fn(),
  closeRedactConfirm: vi.fn(),
}));
vi.mock('@renderer/features/redact/page-text-boxes', () => ({ readPageTextBoxes: vi.fn() }));
vi.mock('@renderer/features/redact/disclosure-store', () => ({
  prepareDisclosure: vi.fn(),
  keepQuotingComments: () => false,
}));
const { saveCombined } = await import('./combine-actions');

const session = (id: string): DocumentSession => ({
  id,
  fileName: `${id}.pdf`,
  filePath: null,
  bytes: new Uint8Array([1]),
  pageCount: 2,
  dirty: true,
});
const file = {
  ...AT_REST,
  read: vi.fn(async (id: string) => session(id)),
  signatures: vi.fn(async () => ({ signatures: [], removed: null })),
  saveAs: vi.fn(async () => ({ filePath: '/out/Combined.pdf', byteLength: 1, savedAt: 'now' })),
};
const MARK = { id: 'm', page: 1, rect: { x: 1, y: 1, width: 9, height: 9 } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('window', { librarius: { file, onProgress: () => () => undefined } });
  useAppStore.setState({ sessions: [session('combined'), session('other')], activeId: 'combined' });
  useFormStore.setState({ edits: {} });
  useRedactionStore.setState({ docId: 'combined', marks: [MARK], shelf: {} });
});

it('asks about marks made on the combined file, and Cancel saves nothing', async () => {
  await saveCombined('combined');
  expect(askAtSave).toHaveBeenCalledWith(1);
  expect(file.saveAs).not.toHaveBeenCalled();
});

it('asks from another tab too, where the marks are on the shelf', async () => {
  useAppStore.setState({ activeId: 'other' });
  useRedactionStore.setState({ docId: 'other', marks: [], shelf: { combined: [MARK] } });
  await saveCombined('combined');
  expect(askAtSave).toHaveBeenCalledWith(1);
  expect(file.saveAs).not.toHaveBeenCalled();
});

it('saves without a question when nothing is marked', async () => {
  useRedactionStore.setState({ marks: [] });
  await saveCombined('combined');
  expect(askAtSave).not.toHaveBeenCalled();
  expect(file.saveAs).toHaveBeenCalledWith('combined', 'Combined.pdf');
});
