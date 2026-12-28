import { describe, expect, it } from 'vitest';
import {
  isShortOfMemory,
  stoppedForMemory,
  tooLargeToFinish,
  tooLargeToStart,
  waitingForMemory,
} from './ocr-memory';

const MB = 1024 * 1024;
const SHORTAGE = { neededBytes: 948 * MB, freeBytes: 611 * MB };

describe('what a scan that does not fit is told', () => {
  it('says the two figures, that nothing was started, and what to do', () => {
    expect(tooLargeToStart(SHORTAGE)).toBe(
      'There is not enough free memory to recognize this scan: it needs about 950 MB and this ' +
        'computer has about 620 MB free right now. It was not started. Waiting a minute may be ' +
        'enough. If it is not, close other programs and try again. If that does not free enough, split the document into smaller files and ' +
        'recognize each one.'
    );
  });

  it('says why it waits, and that it goes on by itself', () => {
    expect(waitingForMemory('opening')).toMatch(/^The document has only just opened/);
    expect(waitingForMemory('other-work')).toMatch(/^Legion PDF is finishing other work/);
    for (const heldBy of ['opening', 'other-work'] as const) {
      expect(waitingForMemory(heldBy)).toContain('Recognition goes on by itself');
      // A wait is not a refusal: the panel must not take it for one.
      expect(isShortOfMemory(waitingForMemory(heldBy))).toBe(false);
    }
  });

  it('says every page was read and only the last step is left', () => {
    const said = tooLargeToFinish(SHORTAGE, { read: 304, total: 304, kept: true });
    expect(said).toContain('All 304 pages had been read, and what was read is kept');
    expect(said).toContain('only this last step is left');
    expect(said).toContain('No text has been added to the document yet.');
  });

  it('says how far a stopped run got', () => {
    const said = stoppedForMemory({ read: 120, total: 304, kept: true });
    expect(said).toContain('Of 304 pages, 120 had been read');
    expect(said).toContain('it goes on from there');
  });

  it('never claims pages are kept when they are not', () => {
    const said = stoppedForMemory({ read: 1, total: 1, kept: false });
    expect(said).toContain('The page had been read; no text was added to any page.');
    expect(said).not.toContain('kept');
  });

  it('is recognized through the wrapping an error picks up on the way to the window', () => {
    const wrapped = `Error invoking remote method 'ocr:run': ShortOfMemoryError: ${tooLargeToStart(SHORTAGE)}`;
    expect(isShortOfMemory(wrapped)).toBe(true);
    expect(isShortOfMemory('Tesseract exited with code 1')).toBe(false);
  });
});
