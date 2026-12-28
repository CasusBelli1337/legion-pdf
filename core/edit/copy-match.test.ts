import { describe, expect, it } from 'vitest';
import { foldMapped, holdsPhrase, replacePhrase, sameWords, tidy } from './copy-match';
import { replacedPhrases, worthFinding } from './copy-phrases';

describe('finding the old words in a title', () => {
  it('reads blanks, tabs, quotes, ligatures and case the way search does', () => {
    expect(sameWords('I.\tINTRODUCTION', 'I. Introduction')).toBe(true);
    expect(sameWords('I.  INTRODUCTION', '  i. introduction ')).toBe(true);
    expect(holdsPhrase('Declaration of O’Brien', "o'brien")).toBe(true);
    expect(holdsPhrase('The ﬁnal order', 'final order')).toBe(true);
    expect(sameWords('', '')).toBe(false);
  });

  it('matches whole words only', () => {
    expect(holdsPhrase('Declaration of Smithson', 'Smith')).toBe(false);
    expect(holdsPhrase('Declaration of Smith, Jr.', 'Smith')).toBe(true);
    expect(holdsPhrase('Exhibit A-1', 'Exhibit A')).toBe(true);
  });

  it('keeps where each folded character came from', () => {
    const folded = foldMapped('A  ﬁ');
    expect(folded.text).toBe('a fi');
    expect(folded.from).toEqual([0, 1, 3, 3]);
  });

  it('replaces or cuts a phrase exactly where the original writes it', () => {
    expect(replacePhrase('I.\tINTRODUCTION', 'introduction', '')).toBe('I.');
    expect(replacePhrase('Declaration of John  Smith', 'John Smith', 'J. Doe')).toBe(
      'Declaration of J. Doe'
    );
    expect(replacePhrase('Smith v. Smith', 'Smith', 'Doe')).toBe('Doe v. Doe');
    expect(replacePhrase('Order on Smith , filed', 'smith', '')).toBe('Order on, filed');
    expect(tidy('  a \n b  ')).toBe('a b');
  });
});

describe('which words an edit took away', () => {
  it('pairs each run of old words with what replaced it', () => {
    expect(
      replacedPhrases('Declaration of John Smith in support', 'Declaration of J. Doe in support')
    ).toEqual([{ old: 'John Smith', new: 'J. Doe' }]);
    expect(replacedPhrases('The deposit was wired by Halverson', 'The deposit was wired')).toEqual([
      { old: 'by Halverson', new: '' },
    ]);
  });

  it('finds two separate changes as two phrases', () => {
    expect(
      replacedPhrases('Ashford paid Meridian on March 3', 'Ashford paid Northwind on April 3')
    ).toEqual([
      { old: 'Meridian', new: 'Northwind' },
      { old: 'March', new: 'April' },
    ]);
  });

  it('does not look for words too slight to mean anything on their own', () => {
    expect(worthFinding('the')).toBe(false);
    expect(worthFinding('of the')).toBe(false);
    expect(worthFinding('A.')).toBe(false);
    expect(worthFinding('Doe')).toBe(true);
    expect(replacedPhrases('in the matter', 'in a matter')).toEqual([]);
  });
});
