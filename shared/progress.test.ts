import { describe, expect, it } from 'vitest';
import type { ProgressEvent } from './types';
import {
  READING_PHASE,
  WRITING_PHASE,
  pagesThenWriting,
  phaseOnly,
  progressPercent,
} from './progress';

describe('progress before the first page and after the last', () => {
  it('names the reading phase, counts every page, then names the writing phase', () => {
    const events: ProgressEvent[] = [];
    const report = pagesThenWriting(
      (event) => events.push(event),
      'doc-1',
      'Stamping Bates numbers'
    );
    for (let page = 1; page <= 3; page += 1) report(page, 3);

    expect(events.map((event) => [event.phase, event.current, event.total])).toEqual([
      [READING_PHASE, 0, 0],
      ['Stamping Bates numbers', 1, 3],
      ['Stamping Bates numbers', 2, 3],
      ['Stamping Bates numbers', 3, 3],
      [WRITING_PHASE, 0, 0],
    ]);
  });

  it('reads a phase with no count as "moving, no number"', () => {
    expect(progressPercent(phaseOnly('doc-1', WRITING_PHASE))).toBeNull();
    expect(progressPercent({ docId: null, phase: 'x', current: 2, total: 4 })).toBe(50);
    expect(progressPercent(null)).toBe(0);
  });

  it('stays inside 0-100 whatever it is handed', () => {
    expect(progressPercent({ docId: null, phase: 'x', current: -4, total: 214 })).toBe(0);
    expect(progressPercent({ docId: null, phase: 'x', current: 999, total: 214 })).toBe(100);
  });
});
