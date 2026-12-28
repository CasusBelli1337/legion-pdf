import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  PAGE_NUMBER_START,
  PAGE_WORDS,
  TOTAL_WORDS,
  type PageNumberForm,
} from './page-number-format';
import { NumberStyleSection } from './page-number-style';

function chooser(form: Partial<PageNumberForm>, first = 1, last = 12): string {
  return renderToStaticMarkup(
    createElement(NumberStyleSection, {
      form: { ...PAGE_NUMBER_START, ...form },
      first,
      last,
      onPick: () => undefined,
      onCustom: () => undefined,
    })
  );
}

const count = (html: string, piece: string) => html.split(piece).length - 1;

describe('the page-number chooser', () => {
  it('is one group of five radio buttons named by how they look', () => {
    const html = chooser({});
    expect(count(html, 'type="radio"')).toBe(5);
    expect(count(html, 'name="page-number-style"')).toBe(5);
    for (const label of ['>Page 1<', '>1 of 12<', '>Page 1 of 12<', '>- 1 -<', '>Custom<']) {
      expect(html).toContain(label);
    }
    expect(count(html, 'checked=""')).toBe(1);
  });

  it('never shows a code the attorney would have to know', () => {
    for (const style of ['page', 'count', 'page-count', 'dashes'] as const) {
      expect(chooser({ style })).not.toMatch(/\{n\}|\{total\}/);
    }
    expect(chooser({ style: 'custom', custom: `Page ${PAGE_WORDS}` })).not.toMatch(/\{n\}/);
  });

  it('previews the first and last numbered pages', () => {
    expect(chooser({})).toContain('Page 1 of 12 … Page 12 of 12');
    expect(chooser({ style: 'page' }, 5, 9)).toContain('Page 5 … Page 9');
  });

  it('shows the Custom box and its two buttons only for Custom', () => {
    expect(chooser({})).not.toContain('Total pages</button>');
    const html = chooser({ style: 'custom', custom: `${PAGE_WORDS} of ${TOTAL_WORDS}` });
    expect(html).toContain(`value="${PAGE_WORDS} of ${TOTAL_WORDS}"`);
    expect(html).toContain('Page number</button>');
    expect(html).toContain('Total pages</button>');
    expect(html).toContain('1 of 12 … 12 of 12');
  });

  it('says what is wrong with Custom wording instead of previewing it', () => {
    const html = chooser({ style: 'custom', custom: 'Draft' });
    expect(html).toContain('Add the page number');
    expect(html).not.toContain('Preview:');
  });
});
