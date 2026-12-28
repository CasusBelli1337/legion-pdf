import { describe, expect, it } from 'vitest';
import { Turn } from './turn';

function busyFor(ms: number): void {
  const end = performance.now() + ms;
  while (performance.now() < end);
}

describe('Turn', () => {
  it('lets waiting work in once a turn has been long, and not before', async () => {
    let ranBetween = 0;
    const timer = setInterval(() => (ranBetween += 1), 0);
    const turn = new Turn();
    await turn.giveWay();
    expect(ranBetween).toBe(0);
    for (let page = 0; page < 5; page += 1) {
      busyFor(15);
      await turn.giveWay();
    }
    clearInterval(timer);
    expect(ranBetween).toBeGreaterThanOrEqual(4);
  });
});
