import { describe, expect, it } from 'vitest';
import { idleFractionBetween, measureMachine } from './machine';

function core(busy: number, idle: number) {
  return { times: { user: busy, nice: 0, sys: 0, irq: 0, idle } };
}

describe('idleFractionBetween', () => {
  it('counts only the time that passed between the samples, across every core', () => {
    const before = [core(9000, 1000), core(0, 5000)];
    const after = [core(9200, 1000), core(50, 5150)];
    expect(idleFractionBetween(before, after)).toBeCloseTo(150 / 400);
  });

  it('calls the machine idle when the counters did not move or are missing', () => {
    expect(idleFractionBetween([core(5, 5)], [core(5, 5)])).toBe(1);
    expect(idleFractionBetween([], [])).toBe(1);
  });
});

describe('measureMachine', () => {
  it('reports usable facts about the machine it runs on', async () => {
    const facts = await measureMachine();
    expect(facts.cores).toBeGreaterThanOrEqual(1);
    expect(facts.freeMemBytes).toBeGreaterThan(0);
    expect(facts.idleFraction).toBeGreaterThanOrEqual(0);
    expect(facts.idleFraction).toBeLessThanOrEqual(1);
  });
});
