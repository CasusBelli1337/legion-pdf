import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CANCELLED,
  answerPrompt,
  useDocumentPromptStore,
} from '@renderer/features/organize/document-prompt';
import { clearedToStart } from './start-gate';
import { AT_REST } from '@renderer/app/at-rest.testkit';

vi.stubGlobal('window', { librarius: { file: AT_REST } });

async function stripIsUp(): Promise<void> {
  await vi.waitFor(() => expect(useDocumentPromptStore.getState().prompt).not.toBeNull());
}

afterEach(() => answerPrompt(CANCELLED));

describe('starting an export', () => {
  it('starts a short export without asking', async () => {
    await expect(clearedToStart('doc-1', 40)).resolves.toBe(true);
    expect(useDocumentPromptStore.getState().prompt).toBeNull();
  });

  it('says how many pages a long export covers, and goes on or stops as the attorney says', async () => {
    const going = clearedToStart('doc-1', 2_500);
    await stripIsUp();
    expect(useDocumentPromptStore.getState().prompt?.message).toBe(
      'The export will go through 2,500 pages, so it may take a while.'
    );
    answerPrompt('go-on');
    await expect(going).resolves.toBe(true);

    const stopping = clearedToStart('doc-1', 2_500);
    await stripIsUp();
    answerPrompt(CANCELLED);
    await expect(stopping).resolves.toBe(false);
  });
});
