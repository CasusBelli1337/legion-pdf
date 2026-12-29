/** Edit Text puts a paragraph's words back on screen: never those under a pending redaction mark. */

import { afterEach, expect, it, vi } from 'vitest';
import type { TextEditBlock } from '@shared/types';
import { useRedactionStore } from '../redact/redaction-store';
import { inspectAt } from './use-block-editing';

const BLOCK = {
  page: 1,
  rect: { x: 72, y: 500, width: 200, height: 40 },
  lines: [],
  text: 'Violet Dune, born 4 May 1971',
  font: { documentFont: 'Helvetica', sizePt: 10, colorHex: '#000000', reusable: true },
} as unknown as TextEditBlock;
const mark = (page: number, x: number) => ({
  id: 'm',
  page,
  rect: { x, y: 505, width: 20, height: 10 },
});
const open = () => {
  vi.stubGlobal('window', { librarius: { edit: { inspect: async () => BLOCK } } });
  return inspectAt('dune', 1, { x: 80, y: 530 });
};

afterEach(() => {
  vi.unstubAllGlobals();
  useRedactionStore.setState({ docId: null, marks: [], shelf: {} });
});

it('does not open a paragraph with a mark on one word of it, and says why', async () => {
  useRedactionStore.setState({ docId: 'dune', marks: [mark(1, 240)] });
  const opened = await open();
  expect(opened.block).toBeNull();
  expect(opened.note).toEqual({
    kind: 'warn',
    text: 'This paragraph has a redaction mark on it. Apply or remove the mark, then edit the text.',
  });
});

it.each([
  ['beside it', mark(1, 300)],
  ['on another page', mark(2, 240)],
])('opens it when the mark is %s', async (_where, other) => {
  useRedactionStore.setState({ docId: 'dune', marks: [other] });
  expect((await open()).block).toBe(BLOCK);
});
