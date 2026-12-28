import { describe, expect, it } from 'vitest';
import { MAX_OCR_WORKERS, planOcrWorkers, replanOcrWorkers } from './worker-plan';
import type { OcrPlanFacts, OcrReplanFacts } from './worker-plan';

const GB = 1024 ** 3;

/** An idle 8-core, 16 GB desktop with a long scan; each case changes what it is about. */
function plan(overrides: Partial<OcrPlanFacts> = {}): number {
  return planOcrWorkers({
    cores: 8,
    freeMemBytes: 10 * GB,
    idleFraction: 0.95,
    pages: 214,
    ...overrides,
  });
}

describe('planOcrWorkers', () => {
  it.each<[string, Partial<OcrPlanFacts>, number]>([
    ['2-core/4 GB laptop, idle', { cores: 2, freeMemBytes: 1.5 * GB }, 2],
    ['2-core/4 GB laptop, little memory left', { cores: 2, freeMemBytes: 1 * GB }, 1],
    ['4-core/8 GB laptop, idle', { cores: 4, freeMemBytes: 4 * GB }, 3],
    ['4-core/8 GB laptop, busy', { cores: 4, freeMemBytes: 3 * GB, idleFraction: 0.2 }, 1],
    ['8-core/16 GB, idle', {}, 7],
    ['8-core/16 GB, half busy', { idleFraction: 0.5 }, 4],
    ['8-core/16 GB, memory is the limit', { freeMemBytes: 2 * GB }, 3],
    ['64-core/256 GB: the cap holds', { cores: 64, freeMemBytes: 200 * GB }, MAX_OCR_WORKERS],
    ['16-core, a spike at the wrong moment', { cores: 16, idleFraction: 0 }, 4],
    ['nearly out of memory', { freeMemBytes: 100 * 1024 * 1024 }, 1],
    ['no free memory at all', { freeMemBytes: 0 }, 1],
    ['fewer pages than the machine could read', { pages: 3 }, 3],
    ['one core', { cores: 1 }, 1],
  ])('%s', (_machine, facts, expected) => {
    expect(plan(facts)).toBe(expected);
  });

  it('lets an explicit request outrank the measurements', () => {
    const strained = { cores: 4, freeMemBytes: 0, idleFraction: 0 };
    expect(plan({ ...strained, requested: 6 })).toBe(6);
    expect(plan({ requested: 1 })).toBe(1);
  });

  it('still holds an explicit request to the cap and the page count', () => {
    expect(plan({ requested: 64 })).toBe(MAX_OCR_WORKERS);
    expect(plan({ requested: 6, pages: 2 })).toBe(2);
  });

  it.each([0, -3, Number.NaN])('ignores a request that makes no sense: %s', (requested) => {
    expect(plan({ requested })).toBe(7);
  });

  it('answers 1 rather than throwing when nothing could be measured', () => {
    const unknown = { cores: Number.NaN, freeMemBytes: Number.NaN, idleFraction: Number.NaN };
    expect(plan(unknown)).toBe(1);
  });
});

describe('replanOcrWorkers', () => {
  /** The laptop from the compatibility test: 12 threads, 8 GB, 1 page being read. */
  function replan(overrides: Partial<OcrReplanFacts> = {}): number {
    return replanOcrWorkers({
      cores: 12,
      freeMemBytes: 1.3 * GB,
      idleFraction: 0.75,
      pages: 280,
      running: 1,
      limit: 1,
      ...overrides,
    });
  }

  it.each<[string, Partial<OcrReplanFacts>, number]>([
    ['memory came back after the open', {}, 2],
    ['still room for another', { running: 3, limit: 3, freeMemBytes: 0.7 * GB }, 4],
    ['room, but not for a whole page more', { running: 3, limit: 3, freeMemBytes: 0.6 * GB }, 3],
    ['into the reserve: one fewer', { running: 4, limit: 4, freeMemBytes: 0.35 * GB }, 3],
    ['far into the reserve, never below one', { running: 2, limit: 2, freeMemBytes: 0 }, 1],
    ['one more at a time, however much is free', { freeMemBytes: 100 * GB }, 2],
    ['a busy processor does not shrink it', { running: 5, limit: 5, idleFraction: 0 }, 5],
    ['nor grow it past a quarter of the cores', { running: 3, limit: 3, idleFraction: 0 }, 3],
    ['one core stays with the window', { cores: 4, running: 3, limit: 3 }, 3],
    ['the cap', { cores: 64, running: 16, limit: 16, freeMemBytes: 100 * GB }, MAX_OCR_WORKERS],
    ['the last pages', { pages: 2, running: 2, limit: 3 }, 2],
    ['nothing could be measured', { running: 3, limit: 3, freeMemBytes: Number.NaN }, 3],
  ])('%s', (_case, facts, expected) => {
    expect(replan(facts)).toBe(expected);
  });
});
