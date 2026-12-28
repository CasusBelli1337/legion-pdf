/**
 * The measuring half of `worker-plan.ts`: what this machine has, and how much of
 * it is free at this moment.
 */

import { availableParallelism, cpus, freemem } from 'node:os';
import type { CpuInfo } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import type { MachineFacts } from './worker-plan';

/** Windows advances its CPU counters about every 16 ms; this spans a dozen ticks. */
const SAMPLE_MS = 200;

type CpuTimes = Pick<CpuInfo, 'times'>;

function totals(sample: readonly CpuTimes[]): { idle: number; all: number } {
  let idle = 0;
  let all = 0;
  for (const { times } of sample) {
    idle += times.idle;
    all += times.user + times.nice + times.sys + times.irq + times.idle;
  }
  return { idle, all };
}

/** Share of CPU time spent idle between two samples; 1 when nothing was counted. */
export function idleFractionBetween(
  before: readonly CpuTimes[],
  after: readonly CpuTimes[]
): number {
  const start = totals(before);
  const end = totals(after);
  const elapsed = end.all - start.all;
  if (elapsed <= 0) return 1;
  return Math.min(1, Math.max(0, (end.idle - start.idle) / elapsed));
}

/** Sampled rather than read from `os.loadavg()`, which is always 0 on Windows. */
export async function measureMachine(): Promise<MachineFacts> {
  const before = cpus();
  await delay(SAMPLE_MS);
  return {
    cores: availableParallelism(),
    freeMemBytes: freemem(),
    idleFraction: idleFractionBetween(before, cpus()),
  };
}
