import { describe, expect, it } from 'vitest';
import { coverReceipt } from './cover-receipt';

describe('coverReceipt', () => {
  it('says the text under the box left the file', () => {
    expect(coverReceipt(3, { glyphsRemoved: 12, notes: [] })).toBe(
      'Covered an area on page 3 and removed the text under it from the file. Now type over it.'
    );
  });

  it("carries the edit engine's note about replacement text it removed too", () => {
    const note = 'It was removed.';
    expect(coverReceipt(2, { glyphsRemoved: 5, notes: [note] })).toBe(
      'Covered an area on page 2 and removed the text under it from the file. It was removed. ' +
        'Now type over it.'
    );
  });

  it('does not claim a removal when there was no text, and names the scan case', () => {
    const line = coverReceipt(1, { glyphsRemoved: 0, notes: [] });
    expect(line).not.toContain('removed the text');
    expect(line).toContain('only covered – Redact removes it');
  });
});
