import { describe, expect, it } from 'vitest';
import { HeavyWork, SETTLE_MS } from './heavy-work';

function harness() {
  const clock = { now: 1_000_000 };
  const work = new HeavyWork(() => clock.now);
  /** A job that runs until its `end` is called. */
  const start = (channel: Parameters<HeavyWork['run']>[0], first = (): void => undefined) => {
    let end = (): void => undefined;
    const done = work.run(channel, async () => {
      first();
      await new Promise<void>((resolve) => (end = resolve));
    });
    return { done, end: () => end() };
  };
  return { clock, work, start };
}

describe('what holds memory the app will give back', () => {
  it('is nothing on an app at rest', () => {
    expect(harness().work.heldBy()).toBeNull();
  });

  it('is the opening of a document for a while after it opens, then nothing', async () => {
    const { clock, work } = harness();
    await work.run('file:open', async () => undefined);
    expect(work.heldBy()).toBe('opening');
    clock.now += SETTLE_MS - 1;
    expect(work.heldBy()).toBe('opening');
    clock.now += 1;
    expect(work.heldBy()).toBeNull();
  });

  it('is another big job while it runs and for a while after', async () => {
    const { clock, work, start } = harness();
    const job = start('export:run');
    clock.now += 10 * SETTLE_MS;
    expect(work.heldBy()).toBe('other-work');
    job.end();
    await job.done;
    expect(work.heldBy()).toBe('other-work');
    clock.now += SETTLE_MS;
    expect(work.heldBy()).toBeNull();
  });

  it('is never the job that asks, nor a small request', async () => {
    const { work } = harness();
    await work.run('file:read', async () => expect(work.heldBy()).toBeNull());
    expect(work.heldBy()).toBeNull();
    expect(await work.run('ocr:run', async () => work.heldBy())).toBeNull();
  });

  it('is not a run that waits for memory itself, or two would wait for each other', async () => {
    const { work, start } = harness();
    const waiting = start('ocr:run', () => work.setWaiting(true));
    expect(work.heldBy()).toBeNull();
    // Refused, it ends as it was: holding nothing.
    waiting.end();
    await waiting.done;
    expect(work.heldBy()).toBeNull();
  });
});
