import { describe, expect, it } from 'vitest';
import { inlineReplacementCount, markedSequences } from './marked-content';

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
const cut = (text: string, range: { start: number; end: number }): string =>
  text.slice(range.start, range.end);

describe('markedSequences', () => {
  it('reads an inline property list: its id and the bytes of each replacement string', () => {
    const text =
      '/Span <</Lang (en-US) /ActualText (Old words \\(with\\) brackets) /MCID 7 /Alt <FEFF0041>>> BDC\n' +
      'BT (Old words) Tj ET\nEMC';
    const [sequence] = markedSequences(encode(text));
    expect(sequence?.mcid).toBe(7);
    expect(sequence?.property).toBeNull();
    expect(sequence?.unread).toBe(false);
    expect(sequence?.draws).toBe(true);
    expect(sequence?.replacementText.map((range) => cut(text, range))).toEqual([
      '/ActualText (Old words \\(with\\) brackets)',
      '/Alt <FEFF0041>',
    ]);
    expect(cut(text, { start: sequence?.bodyStart ?? 0, end: sequence?.bodyEnd ?? 0 })).toBe(
      '\nBT (Old words) Tj ET\n'
    );
  });

  it('cuts a value of any shape out whole, and reads a key spelled with #xx', () => {
    const text =
      '/Span <</Actual#54ext (Old) /E <</Nested (x) /Deep [1 (y) <<>>]>> /Flag true /MCID 2>> BDC EMC';
    const [sequence] = markedSequences(encode(text));
    expect(sequence?.mcid).toBe(2);
    expect(sequence?.draws).toBe(false);
    expect(sequence?.replacementText.map((range) => cut(text, range))).toEqual([
      '/Actual#54ext (Old)',
      '/E <</Nested (x) /Deep [1 (y) <<>>]>>',
    ]);
  });

  it('reports a list given by name, and sequences that nest', () => {
    const text = [
      '/P /MC#30 BDC',
      '/Span <</ActualText (inner)>> BDC (a) Tj EMC',
      '/Artifact BMC EMC',
      'EMC',
      '/P <</MCID 1>> BDC (b) Tj EMC',
    ].join('\n');
    const sequences = markedSequences(encode(text));
    expect(sequences.map((sequence) => sequence.property)).toEqual(['MC0', null, null, null]);
    expect(sequences.map((sequence) => sequence.draws)).toEqual([true, true, false, true]);
    const [outer, inner] = sequences;
    expect((inner?.bodyStart ?? 0) > (outer?.bodyStart ?? 0)).toBe(true);
    expect((inner?.bodyEnd ?? 0) < (outer?.bodyEnd ?? 0)).toBe(true);
    expect(inlineReplacementCount(encode(text))).toBe(1);
  });

  it('says so when a property list cannot be read, and runs an unclosed sequence to the end', () => {
    const text = '/Span <</ActualText [ >> BDC (a) Tj';
    const [sequence] = markedSequences(encode(text));
    expect(sequence?.unread).toBe(true);
    expect(sequence?.replacementText).toEqual([]);
    expect(sequence?.bodyEnd).toBe(text.length);
  });
});
