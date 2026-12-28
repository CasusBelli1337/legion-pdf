import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown } from './markdown-lite';

describe('parseMarkdown', () => {
  it('reads headings, wrapped paragraphs and nested lists the way GitHub shows them', () => {
    const blocks = parseMarkdown(
      [
        '# What it sends',
        '',
        'Nothing from your documents',
        'leaves your computer.',
        '',
        '## Links',
        '',
        '- one item that',
        '  wraps onto a second line;',
        '  - a nested item',
        '- another',
      ].join('\n')
    );
    expect(blocks).toEqual([
      { kind: 'heading', level: 1, text: 'What it sends' },
      { kind: 'paragraph', text: 'Nothing from your documents leaves your computer.' },
      { kind: 'heading', level: 2, text: 'Links' },
      {
        kind: 'list',
        items: [
          { text: 'one item that wraps onto a second line;', depth: 0 },
          { text: 'a nested item', depth: 1 },
          { text: 'another', depth: 0 },
        ],
      },
    ]);
  });

  it('starts a new paragraph after a blank line', () => {
    expect(parseMarkdown('one\n\ntwo')).toEqual([
      { kind: 'paragraph', text: 'one' },
      { kind: 'paragraph', text: 'two' },
    ]);
  });
});

describe('parseInline', () => {
  it('finds bold and code, and leaves the rest as text', () => {
    expect(parseInline('**Short answer:** see `shared/product.ts` now')).toEqual([
      { kind: 'bold', text: 'Short answer:' },
      { kind: 'text', text: ' see ' },
      { kind: 'code', text: 'shared/product.ts' },
      { kind: 'text', text: ' now' },
    ]);
  });
});
