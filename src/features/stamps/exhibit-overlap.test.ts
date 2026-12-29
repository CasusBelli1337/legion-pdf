import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  answerPrompt,
  CANCELLED,
  useDocumentPromptStore,
} from '@renderer/features/organize/document-prompt';
import { EXHIBIT_START } from './exhibit-form';
import { clearedToStamp, runsIn, stampArea } from './exhibit-overlap';
import type { TextRun } from './exhibit-overlap';
import { useRedactionStore } from '../redact/redaction-store';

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
  useRedactionStore.setState({ docId: null, marks: [], shelf: {} });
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
    expect(runsIn(area, [BODY, STAMP], UPRIGHT)).toEqual([STAMP]);
    expect(runsIn(area, [BODY], UPRIGHT)).toEqual([]);
  });

  it('looks at the corner the attorney sees on a turned page', () => {
    const area = stampArea('top-left', { width: 792, height: 612 }, size, 24);
    expect(runsIn(area, [run('EXHIBIT A', 24, 30, 80)], TURNED)).toHaveLength(1);
  });
});

describe('stamping where a stamp already sits', () => {
  it.each<[string, TextRun, string]>([
    ['the run a mark touches', STAMP, 'Page 1 already has text where'],
    [
      'the words beside it',
      run('Bates 0007', 500, 26, 60),
      'Page 1 already has “Bates 0007” where',
    ],
  ])('never quotes words under a pending mark: %s', async (_name, other, said) => {
    runs = other === STAMP ? [STAMP] : [STAMP, other];
    // Over one letter of the stamp's line; the attorney is on another tab by now.
    const mark = { id: 'm', page: 1, rect: { x: 580, y: 25, width: 2, height: 10 } };
    useRedactionStore.setState({ docId: 'other', marks: [], shelf: { d1: [mark] } });
    const asked = clearedToStamp(session, form, [1]);
    await vi.waitFor(() => expect(useDocumentPromptStore.getState().prompt).not.toBeNull());
    const message = useDocumentPromptStore.getState().prompt?.message ?? '';
    expect(message).toContain(said);
    expect(message).not.toContain('EXHIBIT');
    answerPrompt(CANCELLED);
    await asked;
  });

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
