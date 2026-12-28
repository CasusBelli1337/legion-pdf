/**
 * One change to a document at a time, in the order they were asked for.
 *
 * Every change reads a document's bytes, works on them for a while, and writes
 * them back. Two at once would each start from the same bytes, and the second
 * to finish would silently drop the first; a save in the middle would write a
 * document that is about to change and then call it saved. So a change HOLDS
 * the document for its whole length, and whatever only reads it WAITS until
 * nobody does.
 *
 * Who holds and who waits is a table (`electron/ipc/turn-table.ts`), applied by
 * the guard every request passes, not a check in each handler. Centurion's own
 * changes start in this process and take their turn in `electron/ipc/ai.ts`.
 */

interface Turn {
  /** What is being finished, for a sentence: "Finishing Centurion's change". */
  what: string;
  done: Promise<void>;
}

export class DocumentTurns {
  private readonly queues = new Map<string, Turn[]>();

  /** Runs `work` once every change asked for before it has finished, failed or not. */
  async hold<T>(docId: string, what: string, work: () => T | Promise<T>): Promise<T> {
    const queue = this.queues.get(docId) ?? [];
    this.queues.set(docId, queue);
    const before = queue.at(-1)?.done;
    let finish = (): void => undefined;
    const turn: Turn = { what, done: new Promise((resolve) => (finish = resolve)) };
    queue.push(turn);
    try {
      await before;
      return await work();
    } finally {
      queue.splice(queue.indexOf(turn), 1);
      if (queue.length === 0) this.queues.delete(docId);
      finish();
    }
  }

  /** Resolves when no change is under way on any of these documents. */
  async settled(docIds: readonly string[]): Promise<void> {
    const busy = (): Promise<void>[] =>
      docIds.flatMap((docId) => this.queues.get(docId)?.at(-1)?.done ?? []);
    for (let waiting = busy(); waiting.length > 0; waiting = busy()) await Promise.all(waiting);
  }

  /** What is being finished right now, or null when the document is at rest. */
  underway(docId: string): string | null {
    return this.queues.get(docId)?.[0]?.what ?? null;
  }
}

/** One for the process: the guard, Centurion and the quit guard must share it. */
export const documentTurns = new DocumentTurns();
