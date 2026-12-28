import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LongName } from './long-name';

const html = (name: string, place: 'rail' | 'pane' | 'home') =>
  renderToStaticMarkup(createElement(LongName, { name, place }));

/** What is on screen in a narrow row: the part screen readers skip. */
function shown(markup: string): string {
  return /aria-hidden="true">([^<]*)</.exec(markup)?.[1] ?? '';
}

describe('a long name in a narrow place', () => {
  const first =
    'Exhibit 1 – Master Supply and Services Agreement dated March 3, 2023, as amended, First Amendment';
  const second =
    'Exhibit 1 – Master Supply and Services Agreement dated March 3, 2023, as amended, Second Amendment';

  it.each(['rail', 'pane', 'home'] as const)('keeps two exhibits apart in the %s', (place) => {
    const [one, other] = [html(first, place), html(second, place)];
    expect(shown(one)).toMatch(/^Exhibit 1 – .*….*First Amendment$/);
    expect(shown(one)).not.toBe(shown(other));
    expect(one).toContain(`>${first}</span>`);
  });

  it('says a name that fits once', () => {
    expect(html('Exhibit 2.pdf', 'rail').match(/Exhibit 2\.pdf/g)).toHaveLength(1);
  });
});
