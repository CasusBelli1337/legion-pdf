import { describe, expect, it } from 'vitest';
import { shownStrings } from './carrier-text';

describe('shownStrings', () => {
  it('joins the pieces of a TJ array, literal and hex alike', () => {
    expect(shownStrings('[(Dan) -20 <69656C>] TJ')).toBe('Daniel');
  });

  // Node's hex decoder silently drops a lone last digit; a PDF reader reads it as
  // if a 0 followed, so "<4153484652443>" shows "ASHFRD0" and the census must too.
  it('reads the lone last digit of an odd-length hex string as if a 0 followed', () => {
    expect(shownStrings('<4153484652443> Tj')).toBe('ASHFRD0');
  });
});
