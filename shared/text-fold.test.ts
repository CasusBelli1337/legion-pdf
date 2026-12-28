import { describe, expect, it } from 'vitest';
import { fold, foldQuery, isWordChar } from './text-fold';

describe('fold', () => {
  it('makes quotes, dashes and blanks plain', () => {
    expect(fold('O\u2019Brien \u201cquoted\u201d')).toBe('o\'brien "quoted"');
    expect(fold('545\u201145\u20136789 \u2212 x')).toBe('545-45-6789 - x');
    expect(fold('a\u00a0b\u2009c\td')).toBe('a b c d');
  });

  it('splits ligatures and drops what takes no room', () => {
    expect(fold('o\ufb03ce')).toBe('office');
    expect(fold('co\u00adoperate\u200b')).toBe('cooperate');
  });

  it('drops accents, so a name typed without them finds the name written with them', () => {
    expect(fold('Jos\u00e9 Mu\u00f1oz')).toBe('jose munoz');
    expect(fold('Jose\u0301')).toBe('jose');
    expect(foldQuery('JOSE MUNOZ')).toBe(fold('Jos\u00e9 Mu\u00f1oz'));
  });

  it('makes full-width letters and digits the plain ones', () => {
    expect(fold('\uff36\uff41\uff4c\uff45 \uff11\uff12')).toBe('vale 12');
  });

  it('trims a typed term and makes runs of blanks one', () => {
    expect(foldQuery('  Perrin \u00a0 Vale ')).toBe('perrin vale');
  });

  it('knows letters and digits from punctuation', () => {
    expect(isWordChar('a') && isWordChar('7') && isWordChar('\u00e9')).toBe(true);
    expect(isWordChar('-') || isWordChar(' ')).toBe(false);
  });
});
