import { describe, expect, it, vi } from 'vitest';
import { marksFirst, settleInOrder } from './exit-work';

describe('the order an exit settles documents in', () => {
  it('puts the document carrying marks first and keeps the rest in tab order', () => {
    const order = marksFirst([
      { id: 'a', pendingMarks: 0 },
      { id: 'b', pendingMarks: 0 },
      { id: 'c', pendingMarks: 3 },
      { id: 'd', pendingMarks: 0 },
    ]);
    expect(order.map((document) => document.id)).toEqual(['c', 'a', 'b', 'd']);
  });

  it('leaves the list it was given alone', () => {
    const documents = [
      { id: 'a', pendingMarks: 0 },
      { id: 'b', pendingMarks: 1 },
    ];
    marksFirst(documents);
    expect(documents.map((document) => document.id)).toEqual(['a', 'b']);
  });
});

describe('saving one document after another on the way out', () => {
  it('saves every document when each one lands', async () => {
    const save = vi.fn(async (_id: string) => true);
    expect(await settleInOrder(['a', 'b'], save)).toBe(true);
    expect(save.mock.calls.map((call) => call[0])).toEqual(['a', 'b']);
  });

  it('stops at the first that does not land and never touches the rest', async () => {
    const save = vi.fn(async (id: string) => id !== 'b');
    expect(await settleInOrder(['a', 'b', 'c'], save)).toBe(false);
    expect(save.mock.calls.map((call) => call[0])).toEqual(['a', 'b']);
  });
});
