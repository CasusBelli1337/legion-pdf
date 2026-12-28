import { describe, expect, it } from 'vitest';
import { commentRanges, withoutComments } from './scrub-content-comments-lex';
import { drawnTokens, latin1, text } from './scrub-content-comments.testkit';
import type { ComponentsOf } from './scrub-resources-inline';

const noSpaces: ComponentsOf = () => undefined;

/** The comments' text, or null when the stream cannot be read with certainty. */
function comments(content: string | Uint8Array, componentsOf = noSpaces): string[] | null {
  const bytes = typeof content === 'string' ? latin1(content) : content;
  const ranges = commentRanges(bytes, componentsOf);
  return ranges === null
    ? null
    : ranges.map((range) => text(bytes.subarray(range.start, range.end)));
}

function stripped(content: string, keepFinalMark = false): string {
  const bytes = latin1(content);
  const ranges = commentRanges(bytes, noSpaces);
  if (ranges === null) throw new Error('test: unreadable');
  return text(withoutComments(bytes, ranges, keepFinalMark));
}

describe('commentRanges – which `%` starts a comment', () => {
  it('finds a comment up to its line end, LF or CR, and one ending the stream', () => {
    expect(comments('% ZQX one\nq % ZQX two\rQ %ZQX three')).toEqual([
      '% ZQX one',
      '% ZQX two',
      '%ZQX three',
    ]);
  });

  it('reads a `%` inside a comment as part of that comment', () => {
    expect(comments('0 g % 100% sure % really\nf')).toEqual(['% 100% sure % really']);
  });

  it('ends a name, a number or an operator at a `%`, as every viewer does', () => {
    expect(comments('/GS1%a\ngs 12%b\n0 0 m%c\nh')).toEqual(['%a', '%b', '%c']);
  });

  it('leaves a `%` inside a literal string alone, nested parens and escapes included', () => {
    const content = 'BT (Perrin Vale 100% (nested (deep %) %) \\) still % string \\\\) Tj ET';
    expect(comments(content)).toEqual([]);
    expect(comments(`${content} % ZQX after\n`)).toEqual(['% ZQX after']);
  });

  it('leaves a `%` inside a hex string alone', () => {
    expect(comments('BT <41 25 % 42> Tj ET % ZQX real')).toEqual(['% ZQX real']);
  });

  it('leaves a `%` inside a dictionary string alone but not one between its entries', () => {
    expect(comments('/Span << /ActualText (50%) % ZQX\n>> BDC EMC')).toEqual(['% ZQX']);
  });

  it('leaves `%` bytes of inline picture data alone', () => {
    const content = 'q BI /W 4 /H 1 /CS /G /BPC 8 ID %%%%\nEI Q % ZQX real\n';
    expect(comments(content)).toEqual(['% ZQX real']);
  });

  it('sizes a picture in a named colour space through the resources', () => {
    const content = 'BI /W 2 /H 1 /CS /CS0 /BPC 8 ID %%%%%%\nEI % ZQX\n';
    expect(comments(content, () => 3)).toEqual(['% ZQX']);
    expect(comments(content)).toBeNull();
  });

  it('refuses a stream whose inline picture cannot be proved to end', () => {
    expect(comments('BI /W 9 /H 9 /CS /G /BPC 8 /F /Fl ID x%y\nEI % ZQX\n')).toBeNull();
  });

  it('refuses a stream that ends inside a string', () => {
    expect(comments('% ZQX\nBT (never closed % here')).toBeNull();
    expect(comments('% ZQX\nBT (closed (inner) ) Tj (open (inner)')).toBeNull();
    expect(comments('% ZQX\nBT <4142 % no end')).toBeNull();
    expect(comments('% ZQX\nBT (ends on an escape \\)')).toBeNull();
  });

  it('accepts strings that close on the very last byte', () => {
    expect(comments('% ZQX\n(done)')).toEqual(['% ZQX']);
    expect(comments('% ZQX\n<4142>')).toEqual(['% ZQX']);
  });

  it('answers at once for a stream with no `%` at all, readable or not', () => {
    expect(comments('BI /W 9 /H 9 /F /Fl ID xy\nEI (open')).toEqual([]);
  });

  it('reads a long stream in one pass', () => {
    const line = 'BT /F1 12 Tf 72 600 Td (Ashford line) Tj ET\n';
    const content = latin1(`${line.repeat(40000)}% ZQX end`);
    const started = performance.now();
    expect(commentRanges(content, noSpaces)).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe('withoutComments – cutting them out', () => {
  it('keeps every other byte, line ends included', () => {
    const content = '% ZQX one\nBT (100%) Tj ET % ZQX two\r\nq%x\nQ';
    expect(stripped(content)).toBe('\nBT (100%) Tj ET \r\nq\nQ');
  });

  it('draws the same tokens afterwards', () => {
    const content = 'q % ZQX\n1 0 0 1 5 5 cm BI /W 4 /H 1 /CS /G /BPC 8 ID %%%%\nEI Q (a%b) Tj';
    expect(drawnTokens(latin1(stripped(content)))).toEqual(drawnTokens(latin1(content)));
  });

  it('keeps a bare `%` for a comment the stream ends inside, when asked', () => {
    expect(stripped('q 0 g % ZQX tail', true)).toBe('q 0 g %');
    expect(stripped('% ZQX head\nq 0 g % ZQX tail', true)).toBe('\nq 0 g %');
    expect(stripped('q 0 g % ZQX tail')).toBe('q 0 g ');
  });
});
