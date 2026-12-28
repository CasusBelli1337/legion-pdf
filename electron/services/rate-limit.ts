/**
 * "No more than N in this long" for actions a hostile page could otherwise
 * repeat as fast as it likes: emails from the firm's mailbox, guesses at a
 * dropped file's content. The clock is injected so tests do not wait.
 */
export class RateLimit {
  private taken: number[] = [];

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = () => Date.now()
  ) {}

  /** True when one more is allowed, and counts it; false when the limit is reached. */
  take(): boolean {
    const now = this.now();
    this.taken = this.taken.filter((at) => now - at < this.windowMs);
    if (this.taken.length >= this.max) return false;
    this.taken.push(now);
    return true;
  }

  /** Gives the last one back: for a limit that counts only what went wrong. */
  refund(): void {
    this.taken.pop();
  }
}
