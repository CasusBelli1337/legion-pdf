import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LegionCredit } from './legion-credit';

describe('the credit in the footer', () => {
  it('wraps its line away whole when there is no room, never cut mid-word', () => {
    const html = renderToStaticMarkup(createElement(LegionCredit, {}));
    expect(html).toMatch(
      /^<span class="[^"]*h-7[^"]*flex-row-reverse[^"]*flex-wrap[^"]*overflow-hidden/
    );
    expect(html).not.toContain('truncate');
  });

  it('keeps only the link while the footer has something to say', () => {
    const html = renderToStaticMarkup(createElement(LegionCredit, { quiet: true }));
    expect(html).toContain('legion.law');
    expect(html).not.toContain('Built by Legion');
  });
});
