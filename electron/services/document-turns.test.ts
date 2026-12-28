import { describe, expect, it } from 'vitest';
import { DocumentTurns } from './document-turns';

/** A promise the test finishes by hand. */
function gate() {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open };
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('changes to one document', () => {
  it('run one at a time, in the order they were asked for', async () => {
    const turns = new DocumentTurns();
    const first = gate();
    const log: string[] = [];
    const one = turns.hold('doc', 'the first change', async () => {
      log.push('one starts');
      await first.opened;
      log.push('one ends');
    });
    const two = turns.hold('doc', 'the second change', () => void log.push('two'));
    await tick();
    expect(log).toEqual(['one starts']);
    expect(turns.underway('doc')).toBe('the first change');

    first.open();
    await Promise.all([one, two]);
    expect(log).toEqual(['one starts', 'one ends', 'two']);
    expect(turns.underway('doc')).toBeNull();
  });

  it('do not lose the other’s work: both start from the bytes as they stand', async () => {
    const turns = new DocumentTurns();
    let bytes = '';
    const stamp = (mark: string) => async () => {
      const read = bytes;
      await tick();
      bytes = read + mark;
    };
    await Promise.all([turns.hold('doc', 'a', stamp('A')), turns.hold('doc', 'b', stamp('B'))]);
    expect(bytes).toBe('AB');
  });

  it('go on after one that failed, and leave other documents alone', async () => {
    const turns = new DocumentTurns();
    const failed = turns.hold('doc', 'a', () => Promise.reject(new Error('no page 9')));
    const next = turns.hold('doc', 'b', () => 'ran');
    await expect(failed).rejects.toThrow('no page 9');
    await expect(next).resolves.toBe('ran');

    const stuck = gate();
    const held = turns.hold('doc', 'a', () => stuck.opened);
    await expect(turns.hold('other', 'b', () => 'at once')).resolves.toBe('at once');
    stuck.open();
    await held;
  });
});

describe('waiting for a document to be at rest', () => {
  it('lasts until the last change asked for has finished, on every document named', async () => {
    const turns = new DocumentTurns();
    const [first, second] = [gate(), gate()];
    const held = [
      turns.hold('doc', 'a', () => first.opened),
      turns.hold('other', 'b', () => second.opened),
    ];
    let rested = false;
    const waiting = turns.settled(['doc', 'other']).then(() => (rested = true));
    first.open();
    await tick();
    expect(rested).toBe(false);
    second.open();
    await Promise.all([...held, waiting]);
    expect(rested).toBe(true);
  });
});
