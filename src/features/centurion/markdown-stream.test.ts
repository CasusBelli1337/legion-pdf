import { describe, expect, it } from 'vitest';
import { closeOpenMarks } from './markdown-stream';

describe('an answer still arriving', () => {
  it.each([
    ['bold', 'The **limitation of', 'The **limitation of**'],
    ['bold ending in a space', 'The **limitation ', 'The **limitation**'],
    ['italics, as in a case name', 'See *Ashford v. Vant', 'See *Ashford v. Vant*'],
    ['bold inside italics', '*see **this', '*see **this***'],
    ['inline code', 'the `Exhibit', 'the `Exhibit`'],
    ['a half-typed closing pair', 'the **term*', 'the **term**'],
    ['bold in a list item', '* one\n* **two', '* one\n* **two**'],
  ])('closes %s', (_name, arriving, closed) => {
    expect(closeOpenMarks(arriving)).toBe(closed);
  });

  it.each([
    ['a pair with nothing in it yet', 'The **', 'The'],
    ['a dash that would turn the line above into a heading', 'Terms:\n-', 'Terms:\n'],
    ['a heading mark with no words', 'Done.\n\n##', 'Done.\n\n'],
    ['the address of a half-typed link', 'See [the rule](https://exam', 'See the rule'],
  ])('holds back %s', (_name, arriving, shown) => {
    expect(closeOpenMarks(arriving)).toBe(shown);
  });

  it.each([
    'Plain words.',
    'A **finished** pair and `code`.',
    'A pair at the end **done**',
    '* a bullet',
    'Interest at 5 * 3 percent',
    'The file `a*b` is short',
    '[the rule](https://example.com)',
  ])('leaves finished text alone: %s', (text) => {
    expect(closeOpenMarks(text)).toBe(text);
  });

  it('closes an open fence and touches nothing inside it', () => {
    expect(closeOpenMarks('```\na ** b')).toBe('```\na ** b\n```');
    expect(closeOpenMarks('```\na\n```\nThen **this')).toBe('```\na\n```\nThen **this**');
  });

  it('never shows a stray asterisk at any point of an answer', () => {
    const answer = 'The **term** is *two* years.\n\n- **Fee:** $5\n- See **Ex. A** (p. 2)';
    for (let end = 1; end <= answer.length; end += 1) {
      const shown = closeOpenMarks(answer.slice(0, end));
      const bare = shown
        .replace(/\*\*[^\s*](?:[^*]*[^\s*])?\*\*/g, '')
        .replace(/\*[^\s*](?:[^*]*[^\s*])?\*/g, '');
      expect(bare, answer.slice(0, end)).not.toContain('*');
    }
  });
});
