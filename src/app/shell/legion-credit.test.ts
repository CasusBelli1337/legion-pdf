import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LegionCredit } from './legion-credit';

describe('the credit in the footer', () => {
  it('wraps its line away whole when there is no room, never cut mid-word', () => {
    const html = renderToStaticMarkup(createElement(LegionCredit));
    expect(html).toMatch(
      /^<span class="[^"]*h-7[^"]*flex-row-reverse[^"]*flex-wrap[^"]*overflow-hidden/
    );
    expect(html).not.toContain('truncate');
  });

  it('takes no part in what the footer has to say: only the room left decides', () => {
    const footer = readFileSync(join(import.meta.dirname, 'status-footer.tsx'), 'utf8');
    expect(footer).toContain('<LegionCredit />');
    const html = renderToStaticMarkup(createElement(LegionCredit));
    expect(html).toContain('legion.law');
    expect(html).toContain('Built by Legion');
    expect(html).toContain('opacity-100');
  });
});
