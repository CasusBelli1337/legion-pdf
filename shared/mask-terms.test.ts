import { describe, expect, it } from 'vitest';
import { carriesTermToken, maskTermTokens, termTokens } from './mask-terms';

const TERMS = ['Daniel R. Ashford', '545-45-6789'];

describe('masking redacted terms out of file names', () => {
  it('masks every word of a term, whatever separates it', () => {
    expect(maskTermTokens('Statement_of_Daniel_Ashford.pdf', TERMS)).toBe(
      'Statement_of_[redacted]_[redacted].pdf'
    );
    expect(maskTermTokens('Daniel-Ashford statement.pdf', TERMS)).toBe(
      '[redacted]-[redacted] statement.pdf'
    );
    expect(maskTermTokens('ASHFORD statement.pdf', TERMS)).toBe('[redacted] statement.pdf');
  });

  it('masks the pieces of a number too', () => {
    expect(maskTermTokens('ssn 6789.pdf', TERMS)).toBe('ssn [redacted].pdf');
  });

  it('leaves single initials alone and says when a name carries a term', () => {
    expect(termTokens(TERMS)).not.toContain('r');
    expect(carriesTermToken('Vale statement.pdf', TERMS)).toBe(false);
    expect(carriesTermToken('C:\\Matters\\Ashford\\copy.pdf', TERMS)).toBe(true);
  });
});
