import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RedactVerifyResult, RedactionBox } from '@shared/types';
import { keepQuotingComments, prepareDisclosure, useDisclosureStore } from './disclosure-store';

const NAME = 'Daniel R. Ashford';

function searched(page: number): RedactionBox {
  return {
    id: `m${page}`,
    page,
    rect: { x: 1, y: 1, width: 10, height: 10 },
    sourceMatch: { page, text: NAME, index: 0, quads: [] },
  };
}

const RESULT: RedactVerifyResult = {
  verified: false,
  pagesRebuilt: [],
  instancesDestroyed: 0,
  survivingStrings: [NAME],
  terms: [],
  carriers: [{ kind: 'comment', term: NAME, page: 9, where: 'comment on page 9' }],
};

const redact = { verify: vi.fn(async (): Promise<RedactVerifyResult> => RESULT) };
vi.stubGlobal('window', { librarius: { redact } });

beforeEach(() => {
  vi.clearAllMocks();
  useDisclosureStore.setState({ status: 'idle', lines: [], removable: false, removeQuoting: true });
});

describe('the "Also in this file" check', () => {
  it('asks main about the marked terms and lists what it found', async () => {
    await prepareDisclosure('doc-1', [searched(2)]);
    expect(redact.verify).toHaveBeenCalledWith('doc-1', [NAME]);
    expect(useDisclosureStore.getState()).toMatchObject({
      status: 'ready',
      lines: [`1 comment (page 9) quotes "${NAME}"`],
      removable: true,
    });
  });

  it('removes quoting comments unless the attorney unticks the box', async () => {
    await prepareDisclosure('doc-1', [searched(2)]);
    expect(keepQuotingComments()).toBe(false);
    useDisclosureStore.getState().setRemoveQuoting(false);
    expect(keepQuotingComments()).toBe(true);
  });

  it('resets the choice for every new dialog', async () => {
    useDisclosureStore.getState().setRemoveQuoting(false);
    await prepareDisclosure('doc-1', [searched(2)]);
    expect(keepQuotingComments()).toBe(false);
  });

  it('says the check could not run instead of throwing', async () => {
    redact.verify.mockRejectedValueOnce(new Error('main is busy'));
    await prepareDisclosure('doc-1', [searched(2)]);
    expect(useDisclosureStore.getState().status).toBe('failed');
  });

  it('asks nothing for boxes drawn by hand', async () => {
    await prepareDisclosure('doc-1', [
      { id: 'h', page: 1, rect: { x: 1, y: 1, width: 5, height: 5 } },
    ]);
    expect(redact.verify).not.toHaveBeenCalled();
    expect(useDisclosureStore.getState().status).toBe('idle');
  });

  it('drops a slow answer that belongs to an older dialog', async () => {
    let release: (value: RedactVerifyResult) => void = () => undefined;
    redact.verify.mockImplementationOnce(
      () => new Promise<RedactVerifyResult>((resolve) => (release = resolve))
    );
    const older = prepareDisclosure('doc-1', [searched(2)]);
    redact.verify.mockResolvedValueOnce({ ...RESULT, carriers: [] });
    await prepareDisclosure('doc-1', [searched(3)]);
    release(RESULT);
    await older;
    expect(useDisclosureStore.getState().lines).toEqual([]);
  });
});
