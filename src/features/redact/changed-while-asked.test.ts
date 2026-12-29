/**
 * Undo works while a question is on screen: it is a menu key, and a dialog does
 * not stop it. The pages move back, the marks follow them, and the copy taken
 * before the question names the wrong page. Every route that can apply marks
 * must send the version the attorney was asked about, so main can refuse.
 */

import { beforeEach, expect, it, vi } from 'vitest';
import { useAppStore } from '@renderer/app/store';
import {
  fakeBridge,
  mark,
  markThis,
  SOURCE_ID,
  startWithTheSourceOpen,
} from './save-redaction-gate.testkit';
import { useRedactionStore } from './redaction-store';

/** What Undo leaves: pages 1 and 2 changed places, and the window holds the new version. */
function undoMeanwhile(): void {
  useRedactionStore.getState().followPages(SOURCE_ID, { map: [2, 1, 3, 4] });
  const { sessions, replaceSession } = useAppStore.getState();
  const [open] = sessions;
  if (open === undefined) throw new Error('Nothing is open.');
  replaceSession({ ...open, bytes: new Uint8Array([4]), revision: 8 });
}

const answer = vi.fn(async () => {
  undoMeanwhile();
  return 'apply' as const;
});
vi.mock('./redact-confirm-host', () => ({
  askToDestroy: async () => (await answer()) === 'apply',
  askAtSave: () => answer(),
  askAtExit: () => answer(),
  reportRedactProgress: vi.fn(),
  closeRedactConfirm: vi.fn(),
}));
vi.mock('./page-text-boxes', () => ({ readPageTextBoxes: vi.fn() }));
vi.mock('./disclosure-store', () => ({
  prepareDisclosure: vi.fn(),
  keepQuotingComments: () => false,
}));
const refresh = vi.fn(async (_docId: string) => undefined);
vi.mock('@renderer/app/document-work', () => ({
  whenSettled: vi.fn(),
  refresh: (docId: string) => refresh(docId),
}));
const writeTypedAnswers = vi.fn();
vi.mock('@renderer/features/forms/save-filling', () => ({
  writeTypedAnswers: () => writeTypedAnswers(),
}));

const { confirmAndApply } = await import('./confirm-apply');
const { redactionGateFor } = await import('./save-redaction-gate');
const { exitGateFor } = await import('./exit-gate');

const { file, redact, onProgress } = fakeBridge();
vi.stubGlobal('window', { librarius: { file, redact, onProgress } });

beforeEach(() => {
  vi.clearAllMocks();
  startWithTheSourceOpen();
  markThis(SOURCE_ID, [mark('a', 1)]);
  redact.apply.mockRejectedValue(new Error('Refused by the main process.'));
});

it.each([
  ['the Apply button', () => confirmAndApply(SOURCE_ID)],
  ['Save', () => redactionGateFor(SOURCE_ID)],
  ['Print', () => exitGateFor(SOURCE_ID, 'print')],
])('%s sends the marks with the version they were drawn on', async (_name, go) => {
  await go();
  await vi.waitFor(() => expect(redact.apply).toHaveBeenCalledOnce());
  expect(redact.apply).toHaveBeenCalledWith(
    SOURCE_ID,
    expect.objectContaining({ boxes: [mark('a', 1)], revision: 7 })
  );
  expect(useRedactionStore.getState().marks[0]?.page).toBe(2);
  expect(file.saveAs).not.toHaveBeenCalled();
});

it('nothing is asked of main when the document closed behind the question', async () => {
  answer.mockResolvedValueOnce('apply');
  useAppStore.setState({ sessions: [] });
  await redactionGateFor(SOURCE_ID);
  expect(redact.apply).not.toHaveBeenCalled();
  expect(useRedactionStore.getState().run.error).toMatch(/nothing was redacted/);
});

it('reads the document again after a refusal, so the next try is not refused for the same reason', async () => {
  await redactionGateFor(SOURCE_ID);
  expect(refresh).toHaveBeenCalledWith(SOURCE_ID);
});

it('answers typed into a form, written first, are part of the version that is sent', async () => {
  writeTypedAnswers.mockImplementationOnce(undoMeanwhile);
  answer.mockResolvedValueOnce('apply');
  await confirmAndApply(SOURCE_ID);
  await vi.waitFor(() => expect(redact.apply).toHaveBeenCalledOnce());
  expect(redact.apply).toHaveBeenCalledWith(
    SOURCE_ID,
    expect.objectContaining({ boxes: [expect.objectContaining({ page: 2 })], revision: 8 })
  );
});

it('asks nothing and makes no copy when an answer written first cleared a mark over it', async () => {
  markThis(SOURCE_ID, [mark('kept', 1), mark('over the answer', 2)]);
  const { rect } = mark('over the answer', 2);
  writeTypedAnswers.mockImplementationOnce(() => {
    useRedactionStore.getState().followPages(SOURCE_ID, { changed: [{ page: 2, rect }] });
  });
  await expect(confirmAndApply(SOURCE_ID)).resolves.toBe(false);
  expect(answer).not.toHaveBeenCalled();
  expect(redact.apply).not.toHaveBeenCalled();
  expect(useRedactionStore.getState().marks.map(({ id }) => id)).toEqual(['kept']);
});
