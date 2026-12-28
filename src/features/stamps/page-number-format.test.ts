import { describe, expect, it } from 'vitest';
import {
  MAX_TEMPLATE,
  PAGE_NUMBER_PRESETS,
  PAGE_NUMBER_START,
  PAGE_NUMBER_STYLES,
  PAGE_WORDS,
  TOTAL_WORDS,
  customProblem,
  formProblem,
  formTemplate,
  insertAtCaret,
  pickStyle,
  presetFor,
  presetTemplate,
  previewLine,
  renderPageNumber,
  styleLabel,
  toPlainWords,
  toTemplate,
} from './page-number-format';

describe('the page-number styles', () => {
  it('offers the four looks and Custom, with Page 1 of 12 picked first', () => {
    expect(PAGE_NUMBER_PRESETS.map((preset) => preset.template)).toEqual([
      'Page {n}',
      '{n} of {total}',
      'Page {n} of {total}',
      '- {n} -',
    ]);
    expect(PAGE_NUMBER_STYLES.at(-1)).toBe('custom');
    expect(PAGE_NUMBER_START.style).toBe('page-count');
    expect(presetTemplate('page-count')).toBe('Page {n} of {total}');
    expect(formTemplate(PAGE_NUMBER_START)).toBe('Page {n} of {total}');
  });

  it('names each choice by what it looks like on the first page of this run', () => {
    const labels = PAGE_NUMBER_STYLES.map((style) => styleLabel(style, 1, 12));
    expect(labels).toEqual(['Page 1', '1 of 12', 'Page 1 of 12', '- 1 -', 'Custom']);
    expect(styleLabel('count', 5, 16)).toBe('5 of 16');
  });

  it('knows a preset by its exact template, and nothing else as one', () => {
    expect(presetFor('Page {n} of {total}')).toBe('page-count');
    expect(presetFor('- {n} -')).toBe('dashes');
    expect(presetFor('page {n}')).toBeNull();
    expect(presetFor('Bates {n}')).toBeNull();
  });
});

describe('the Custom box speaks plain words, core gets codes', () => {
  it('shows the codes as words the attorney can read', () => {
    expect(toPlainWords('Page {n} of {total}')).toBe(`Page ${PAGE_WORDS} of ${TOTAL_WORDS}`);
    expect(toPlainWords('{n}/{n}')).toBe(`${PAGE_WORDS}/${PAGE_WORDS}`);
  });

  it('turns the words back into the template, whatever their case', () => {
    expect(toTemplate('Page [page number] of [total pages]')).toBe('Page {n} of {total}');
    expect(toTemplate('[Page Number] / [TOTAL PAGES]')).toBe('{n} / {total}');
    expect(toTemplate('Exhibit 3, page [page number]')).toBe('Exhibit 3, page {n}');
  });

  it('round-trips every preset', () => {
    for (const { template } of PAGE_NUMBER_PRESETS) {
      expect(toTemplate(toPlainWords(template))).toBe(template);
    }
  });

  it('sends the preset template for a preset and the converted words for Custom', () => {
    expect(formTemplate({ style: 'dashes', custom: 'ignored' })).toBe('- {n} -');
    expect(formTemplate({ style: 'custom', custom: `p. ${PAGE_WORDS}` })).toBe('p. {n}');
  });
});

describe('what the panel stamps matches core', () => {
  // The same outputs core/stamps/page-numbers.test.ts pins for pageNumberLabel.
  it('fills the template exactly as core does', () => {
    expect(renderPageNumber('Page {n} of {total}', 3, 12)).toBe('Page 3 of 12');
    expect(renderPageNumber('{n}/{total}', 1, 1)).toBe('1/1');
    expect(renderPageNumber('- {n} -', 7, 30)).toBe('- 7 -');
  });

  it('previews the first and last pages of the run', () => {
    expect(previewLine('Page {n} of {total}', 1, 12)).toBe('Page 1 of 12 … Page 12 of 12');
    expect(previewLine('- {n} -', 5, 9)).toBe('- 5 - … - 9 -');
  });

  it('previews one page once', () => {
    expect(previewLine('Page {n} of {total}', 1, 1)).toBe('Page 1 of 1');
  });
});

describe('choosing a style', () => {
  it('starts an empty Custom box from the style that was showing', () => {
    const form = pickStyle({ ...PAGE_NUMBER_START, style: 'count' }, 'custom');
    expect(form.style).toBe('custom');
    expect(form.custom).toBe(`${PAGE_WORDS} of ${TOTAL_WORDS}`);
  });

  it('keeps wording the attorney already wrote', () => {
    const typed = { ...PAGE_NUMBER_START, custom: `Vol. 2 – ${PAGE_WORDS}` };
    expect(pickStyle(typed, 'custom').custom).toBe(`Vol. 2 – ${PAGE_WORDS}`);
    expect(pickStyle({ ...typed, style: 'custom' }, 'page').custom).toBe(`Vol. 2 – ${PAGE_WORDS}`);
  });

  it('changes only the style for a preset', () => {
    expect(pickStyle(PAGE_NUMBER_START, 'page')).toEqual({ ...PAGE_NUMBER_START, style: 'page' });
  });
});

describe('Custom wording that cannot stamp yet', () => {
  it('asks for words when the box is empty', () => {
    expect(customProblem('   ')).toBe('Type what each page should say.');
  });

  it('asks for the page number when there is none', () => {
    expect(customProblem(`Draft – ${TOTAL_WORDS}`)).toMatch(/click "Page number"/);
  });

  it('refuses wording longer than core takes, measured as core measures it', () => {
    const fits = `${PAGE_WORDS}${'x'.repeat(MAX_TEMPLATE - 3)}`;
    expect(customProblem(fits)).toBeNull();
    expect(customProblem(`${fits}x`)).toMatch(/too long/);
  });

  it('never blocks a preset', () => {
    expect(formProblem({ style: 'page', custom: '' })).toBeNull();
    expect(formProblem({ style: 'custom', custom: `Page ${PAGE_WORDS}` })).toBeNull();
  });
});

describe('putting a placeholder at the caret', () => {
  it('puts it where the caret is', () => {
    expect(insertAtCaret('Page  of 12', PAGE_WORDS, 5, 5)).toEqual({
      text: `Page ${PAGE_WORDS} of 12`,
      caret: 5 + PAGE_WORDS.length,
    });
  });

  it('replaces a selection', () => {
    expect(insertAtCaret('Page X of Y', TOTAL_WORDS, 10, 11).text).toBe(`Page X of ${TOTAL_WORDS}`);
  });

  it('adds a space so the number does not run into a word', () => {
    const edit = insertAtCaret('Page', PAGE_WORDS, 4, 4);
    expect(edit).toEqual({ text: `Page ${PAGE_WORDS}`, caret: `Page ${PAGE_WORDS}`.length });
    expect(insertAtCaret('ofpages', PAGE_WORDS, 2, 2).text).toBe(`of ${PAGE_WORDS} pages`);
    expect(insertAtCaret(PAGE_WORDS, TOTAL_WORDS, null, null).text).toBe(
      `${PAGE_WORDS} ${TOTAL_WORDS}`
    );
  });

  it('adds no space next to punctuation or a space already there', () => {
    expect(insertAtCaret('- ', PAGE_WORDS, 2, 2).text).toBe(`- ${PAGE_WORDS}`);
    expect(insertAtCaret('()', PAGE_WORDS, 1, 1).text).toBe(`(${PAGE_WORDS})`);
    expect(insertAtCaret('', PAGE_WORDS, 0, 0)).toEqual({
      text: PAGE_WORDS,
      caret: PAGE_WORDS.length,
    });
  });

  it('appends when the box has no caret, and keeps a stray caret inside the text', () => {
    expect(insertAtCaret('p.', PAGE_WORDS, null, null).text).toBe(`p.${PAGE_WORDS}`);
    expect(insertAtCaret('p.', PAGE_WORDS, 99, 120).text).toBe(`p.${PAGE_WORDS}`);
    expect(insertAtCaret('p.', PAGE_WORDS, -4, 1).text).toBe(`${PAGE_WORDS}.`);
  });
});
