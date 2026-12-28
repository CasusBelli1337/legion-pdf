/**
 * The renderer's half of the "before it leaves" gate (R6-M2): nothing found
 * says nothing; something found asks, in the panel for an upload and above the
 * page for Print; only "send as it is" lets the document go, and main is told.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CarriedItem, LeaveSurvey } from '@shared/carried';

const removeHiddenInformation = vi.fn();
vi.mock('@renderer/app/tool-actions', () => ({ removeHiddenInformation }));

const survey = vi.fn<(docId: string, exit: string) => Promise<LeaveSurvey>>();
const allow = vi.fn<(docId: string, exit: string, remember: boolean) => Promise<void>>();
vi.stubGlobal('window', { librarius: { leave: { survey, allow } } });

const { clearedToCarry } = await import('./carry-gate');
const { answerCarry, setRemember, useCarryQuestion } = await import('./carry-question');
const { answerPrompt, toggleLine, useDocumentPromptStore } =
  await import('@renderer/features/organize/document-prompt');
const { useAppStore } = await import('@renderer/app/store');

const COMMENTS: CarriedItem = { kind: 'comments', count: 3, pages: [1, 2] };
const AUTHOR: CarriedItem = { kind: 'properties', count: 1, pages: [], author: 'Dana Whitfield' };
const FORM: CarriedItem = { kind: 'form-values', count: 4, pages: [] };

function found(items: CarriedItem[], unsaved = false): LeaveSurvey {
  return { items, unsaved, ask: items.length > 0 };
}

/** Lets the gate reach its question. */
async function asked(): Promise<void> {
  await vi.waitFor(() => {
    const waiting =
      useCarryQuestion.getState().question !== null ||
      useDocumentPromptStore.getState().prompt !== null;
    if (!waiting) throw new Error('no question yet');
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  allow.mockResolvedValue(undefined);
  answerCarry('cancel');
  useAppStore.setState({ error: null });
});

describe('clearedToCarry – nothing to say', () => {
  it('lets a clean document go without a strip and without recording anything', async () => {
    survey.mockResolvedValue(found([]));
    expect(await clearedToCarry('doc-1', 'esign')).toBe(true);
    expect(useCarryQuestion.getState().question).toBeNull();
    expect(allow).not.toHaveBeenCalled();
  });

  it('does not ask again once main says the attorney asked not to be', async () => {
    survey.mockResolvedValue({ items: [COMMENTS], unsaved: false, ask: false });
    expect(await clearedToCarry('doc-1', 'esign')).toBe(true);
    expect(useCarryQuestion.getState().question).toBeNull();
  });
});

describe('clearedToCarry – before an upload', () => {
  it('shows what the file carries and waits', async () => {
    survey.mockResolvedValue(found([COMMENTS, AUTHOR, FORM], true));
    const cleared = clearedToCarry('doc-1', 'esign');
    await asked();
    const question = useCarryQuestion.getState().question;
    expect(question?.docId).toBe('doc-1');
    expect(question?.survey.items).toEqual([COMMENTS, AUTHOR, FORM]);
    expect(question?.survey.unsaved).toBe(true);
    answerCarry('cancel');
    expect(await cleared).toBe(false);
  });

  it('“Send as it is” tells main, then lets it go', async () => {
    survey.mockResolvedValue(found([COMMENTS]));
    const cleared = clearedToCarry('doc-1', 'esign');
    await asked();
    answerCarry('go');
    expect(await cleared).toBe(true);
    expect(allow).toHaveBeenCalledWith('doc-1', 'esign', false);
  });

  it('carries “do not ask again” to main, which keeps it for the session only', async () => {
    survey.mockResolvedValue(found([COMMENTS]));
    const cleared = clearedToCarry('doc-1', 'esign');
    await asked();
    setRemember(true);
    answerCarry('go');
    expect(await cleared).toBe(true);
    expect(allow).toHaveBeenCalledWith('doc-1', 'esign', true);
  });

  it('“Cancel” sends nothing and records nothing', async () => {
    survey.mockResolvedValue(found([COMMENTS]));
    const cleared = clearedToCarry('doc-1', 'esign');
    await asked();
    setRemember(true);
    answerCarry('cancel');
    expect(await cleared).toBe(false);
    expect(allow).not.toHaveBeenCalled();
    expect(removeHiddenInformation).not.toHaveBeenCalled();
  });

  it('“Remove hidden information” opens that tool and sends nothing', async () => {
    survey.mockResolvedValue(found([COMMENTS]));
    const cleared = clearedToCarry('doc-1', 'esign');
    await asked();
    answerCarry('remove');
    expect(await cleared).toBe(false);
    expect(removeHiddenInformation).toHaveBeenCalledTimes(1);
    expect(allow).not.toHaveBeenCalled();
  });

  it('a second question answers the first “cancel”', async () => {
    survey.mockResolvedValue(found([COMMENTS]));
    const first = clearedToCarry('doc-1', 'esign');
    await asked();
    const second = clearedToCarry('doc-2', 'esign');
    expect(await first).toBe(false);
    await vi.waitFor(() => expect(useCarryQuestion.getState().question?.docId).toBe('doc-2'));
    answerCarry('cancel');
    expect(await second).toBe(false);
  });

  it('a survey that fails is never permission to send', async () => {
    survey.mockRejectedValue(new Error('That document is no longer open.'));
    expect(await clearedToCarry('doc-1', 'esign')).toBe(false);
    expect(useAppStore.getState().error).toContain('so nothing left');
  });

  it('an answer main would not take is never permission to send', async () => {
    survey.mockResolvedValue(found([COMMENTS]));
    allow.mockRejectedValue(new Error('refused'));
    const cleared = clearedToCarry('doc-1', 'esign');
    await asked();
    answerCarry('go');
    expect(await cleared).toBe(false);
  });
});

describe('clearedToCarry – before Print', () => {
  it('says what prints of the comments, in the strip above the page', async () => {
    survey.mockResolvedValue(found([COMMENTS]));
    const cleared = clearedToCarry('doc-1', 'print');
    await asked();
    const prompt = useDocumentPromptStore.getState().prompt;
    expect(prompt?.message).toBe('This document has 3 comments and markups.');
    expect(prompt?.details).toEqual([
      'Highlights print where they show on the page. A note’s icon prints only if the PDF carries a picture of it, as notes added in Legion PDF do. The words inside a note are not printed.',
    ]);
    expect(prompt?.choices.map((choice) => choice.label)).toEqual(['Print', 'Cancel']);
    expect(useCarryQuestion.getState().question).toBeNull();
    answerPrompt('cancel');
    expect(await cleared).toBe(false);
    expect(allow).not.toHaveBeenCalled();
  });

  it('prints, and remembers not to ask again when that is ticked', async () => {
    survey.mockResolvedValue(found([COMMENTS]));
    const cleared = clearedToCarry('doc-1', 'print');
    await asked();
    toggleLine('remember');
    answerPrompt('print');
    expect(await cleared).toBe(true);
    expect(allow).toHaveBeenCalledWith('doc-1', 'print', true);
  });
});
