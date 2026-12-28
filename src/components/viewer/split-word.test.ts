/**
 * Live QA 2026-12-27: a double-click on a word split across a line end
 * selected only the half that was clicked.
 */

import { describe, expect, it } from 'vitest';
import { headOnPreviousLine, onDifferentLines, tailOnNextLine } from './split-word';

describe('a double-click on half of a hyphenated word', () => {
  const FIRST = 'must be inspected every Monday morn-';
  const SECOND = 'ing before any crew member climbs.';

  it('takes the rest of the word from the next line', () => {
    // "morn" is selected: the browser stops before the hyphen.
    expect(tailOnNextLine(FIRST, FIRST.length - 1, SECOND)).toBe(3);
  });

  it('takes the start of the word from the line above', () => {
    expect(headOnPreviousLine(SECOND, 0, FIRST)).toBe(FIRST.indexOf('morn-'));
  });

  it('leaves a word alone that is not at the line end, or is not broken', () => {
    expect(tailOnNextLine(FIRST, FIRST.indexOf(' every'), SECOND)).toBe(0);
    expect(tailOnNextLine('the crew climbs.', 15, 'Then it rests.')).toBe(0);
    expect(headOnPreviousLine(SECOND, 4, FIRST)).toBe(-1);
    expect(headOnPreviousLine('Then it rests.', 0, 'the crew climbs.')).toBe(-1);
  });

  it('does not join a hyphen that copying would keep', () => {
    expect(tailOnNextLine('the plaintiff was self-', 22, 'Employed at the time')).toBe(0);
    expect(headOnPreviousLine('Employed at the time', 0, 'the plaintiff was self-')).toBe(-1);
  });

  it('only joins across a line break', () => {
    const line = { text: '', top: 100, height: 14 };

    expect(onDifferentLines(line, { ...line, top: 124 })).toBe(true);
    expect(onDifferentLines(line, { ...line, top: 101 })).toBe(false);
  });
});
