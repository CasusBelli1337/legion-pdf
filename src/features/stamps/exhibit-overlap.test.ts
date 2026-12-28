import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  answerPrompt,
  CANCELLED,
  useDocumentPromptStore,
} from '@renderer/features/organize/document-prompt';
import { EXHIBIT_START } from './exhibit-form';
import { clearedToStamp, stampArea, wordsIn } from './exhibit-overlap';
import type { TextRun } from './exhibit-overlap';

const PAGE = { width: 612, height: 792 };
/** pdf.js' transform for an upright letter page: the same points, measured from the top. */
const UPRIGHT = [1, 0, 0, -1, 0, 792];
/** The same page shown turned a quarter clockwise. */
const TURNED = [0, 1, 1, 0, 0, 0];

function run(str: string, x: number, y: number, width: number): TextRun {
  return { str, width, height: 14, transform: [14, 0, 0, 14, x, y] };
}

const STAMP = run('EXHIBIT A', 508, 24, 80);
const BODY = run('The pumps were inspected twice.', 72, 400, 200);

const page = {
  getViewport: () => ({ ...PAGE, transform: UPRIGHT }),
  getTextContent: async () => ({ items: runs }),
};
let runs: TextRun[] = [];
const release = vi.fn();
vi.mock('@renderer/components/viewer', () => ({
  acquireDocument: async () => ({ getPage: async () => page }),
  releaseDocument: () => release(),
}));

const session = { id: 'd1', bytes: new Uint8Array([1]) };
const { form } = EXHIBIT_START;

beforeEach(() => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext(): object {
        return { measureText: () => ({ width: 80 }) };
      }
    }
  );
});
afterEach(() => {
  answerPrompt(CANCELLED);
  vi.unstubAllGlobals();
});

describe('where a stamp lands', () => {
  const size = { width: 80, height: 10 };

  it.each([
    ['top-left', 24, 24],
    ['bottom-right', 508, 758],
    ['bottom-center', 266, 758],
  ] as const)('%s', (position, left, top) => {
    expect(stampArea(position, PAGE, size, 24)).toMatchObject({ left, top });
  });

  it('finds the words in the way, and only those', () => {
    const area = stampArea('bottom-right', PAGE, size, 24);
    expect(wordsIn(area, [BODY, STAMP], UPRIGHT)).toBe('EXHIBIT A');
    expect(wordsIn(area, [BODY], UPRIGHT)).toBe('');
  });

  it('looks at the corner the attorney sees on a turned page', () => {
    const area = stampArea('top-left', { width: 792, height: 612 }, size, 24);
    expect(wordsIn(area, [run('EXHIBIT A', 24, 30, 80)], TURNED)).toBe('EXHIBIT A');
  });
});

describe('stamping where a stamp already sits', () => {
  it('stamps an empty corner at once', async () => {
    runs = [BODY];
    await expect(clearedToStamp(session, form, [1])).resolves.toBe(true);
    expect(useDocumentPromptStore.getState().prompt).toBeNull();
    expect(release).toHaveBeenCalled();
  });

  it.each([
    [CANCELLED, false],
    ['anyway', true],
  ])('warns first, in a plain sentence: %s', async (choice, stamps) => {
    runs = [BODY, STAMP];
    const asked = clearedToStamp(session, form, [1]);
    await vi.waitFor(() => expect(useDocumentPromptStore.getState().prompt).not.toBeNull());
    expect(useDocumentPromptStore.getState().prompt?.message).toBe(
      'Page 1 already has “EXHIBIT A” where this stamp goes, so the two would print over each other.'
    );
    answerPrompt(choice);
    await expect(asked).resolves.toBe(stamps);
  });
});
