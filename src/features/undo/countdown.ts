/**
 * How long the footer's "Undo" link stays, as plain arithmetic so it is tested:
 * a few seconds, with the clock stopped while the pointer is on the link or the
 * keyboard is, because a link that vanishes under the hand reaching for it is
 * worse than no link.
 */

/** Long enough to read the line and decide; short enough not to linger. */
export const UNDO_LINK_MS = 8000;

export interface Countdown {
  /** Time left when the clock last stopped (or started). */
  remaining: number;
  /** When the clock started running again; null while it is stopped. */
  runningSince: number | null;
}

export function startCountdown(now: number, total = UNDO_LINK_MS): Countdown {
  return { remaining: total, runningSince: now };
}

export function timeLeft(countdown: Countdown, now: number): number {
  if (countdown.runningSince === null) return countdown.remaining;
  return Math.max(0, countdown.remaining - (now - countdown.runningSince));
}

export function pauseCountdown(countdown: Countdown, now: number): Countdown {
  if (countdown.runningSince === null) return countdown;
  return { remaining: timeLeft(countdown, now), runningSince: null };
}

export function resumeCountdown(countdown: Countdown, now: number): Countdown {
  if (countdown.runningSince !== null) return countdown;
  return { ...countdown, runningSince: now };
}
