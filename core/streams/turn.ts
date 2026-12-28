/**
 * Long work over a whole document runs in the main process, which also carries
 * every click and scroll to the window. A loop that asks for its turn between
 * pages keeps the window answering, at the cost of a pause every few pages.
 */

/** Short of the 16 ms a frame has. */
const TURN_MS = 12;

export class Turn {
  private started = performance.now();

  /** Lets waiting work run, but only once this turn has gone on long enough to matter. */
  async giveWay(): Promise<void> {
    if (performance.now() - this.started < TURN_MS) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    this.started = performance.now();
  }
}
