import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown } from './markdown';
import { linkAddress } from './markdown-link';

const html = (text: string): string => renderToStaticMarkup(createElement(Markdown, { text }));

describe('which addresses become links', () => {
  it('takes a real https address', () => {
    expect(linkAddress('https://courts.example/rule')).toBe('https://courts.example/rule');
  });

  it.each([
    undefined,
    '',
    '#damages',
    'Confidential.',
    'http://courts.example',
    'javascript:alert(1)',
    'mailto:clerk@example.com',
    'file:///C:/secret.pdf',
    'https://courts.example@elsewhere.example',
    'https://',
  ])('leaves %s as words', (href) => {
    expect(linkAddress(href)).toBeNull();
  });
});

describe("Centurion's answer as prose", () => {
  it('draws a link that never opens a window of its own', () => {
    const drawn = html('[the rule](https://courts.example/rule)');
    expect(drawn).toContain('href="https://courts.example/rule"');
    expect(drawn).not.toContain('target=');
    expect(html('[Damages](#damages)')).not.toContain('<a');
  });

  it('never fetches an image: its description stands in', () => {
    const drawn = html('![the site plan](https://elsewhere.example/beacon.png)');
    expect(drawn).not.toContain('<img');
    expect(drawn).not.toContain('beacon');
    expect(drawn).toContain('the site plan');
  });

  it('flattens every heading to one level', () => {
    const drawn = html('# One\n\n#### Four');
    expect(drawn.match(/<h3/g)).toHaveLength(2);
    expect(drawn).not.toMatch(/<h[12456]/);
  });

  it('shows raw HTML from a document as words', () => {
    expect(html('It says <script>x</script>')).toContain('&lt;script&gt;');
  });

  it('draws a task as a mark, not a box to click', () => {
    const drawn = html('- [x] Served\n- [ ] Filed');
    expect(drawn).not.toContain('<input');
    expect(drawn).toContain('☑');
    expect(drawn).toContain('☐');
  });

  it('puts a table in a box of its own that scrolls', () => {
    expect(html('| A | B |\n| --- | --- |\n| 1 | 2 |')).toMatch(/overflow-x-auto"><table/);
  });

  it('reads one tilde as "about", not as struck out', () => {
    expect(html('between ~5 and ~10 days')).not.toContain('<del');
  });
});
