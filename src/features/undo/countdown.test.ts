import { describe, expect, it } from 'vitest';
import {
  pauseCountdown,
  resumeCountdown,
  startCountdown,
  timeLeft,
  UNDO_LINK_MS,
} from './countdown';

describe("the footer Undo link's clock", () => {
  it('runs for about eight seconds', () => {
    const clock = startCountdown(1000);
    expect(UNDO_LINK_MS).toBe(8000);
    expect(timeLeft(clock, 1000)).toBe(8000);
    expect(timeLeft(clock, 6000)).toBe(3000);
    expect(timeLeft(clock, 20_000)).toBe(0);
  });

  // The pointer resting on the link, or the keyboard on it, stops the clock.
  it('stands still while paused and picks up where it stopped', () => {
    const paused = pauseCountdown(startCountdown(0), 5000);
    expect(timeLeft(paused, 60_000)).toBe(3000);
    const resumed = resumeCountdown(paused, 60_000);
    expect(timeLeft(resumed, 62_000)).toBe(1000);
  });

  it('ignores a second pause or a second resume', () => {
    const paused = pauseCountdown(startCountdown(0), 2000);
    expect(pauseCountdown(paused, 7000)).toBe(paused);
    const running = resumeCountdown(paused, 7000);
    expect(resumeCountdown(running, 9000)).toBe(running);
  });
});
