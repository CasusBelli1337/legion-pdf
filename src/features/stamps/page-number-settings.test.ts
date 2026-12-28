import { describe, expect, it } from 'vitest';
import { persistedSetting, type StorageLike } from '@renderer/lib/persisted-settings';
import { PAGE_NUMBER_START, PAGE_WORDS, TOTAL_WORDS } from './page-number-format';
import {
  formFromMemory,
  memoryFromForm,
  pageNumberMemory,
  parsePageNumberMemory,
  type PageNumberMemory,
} from './page-number-settings';

function fakeStorage(seed: Record<string, string> = {}): StorageLike {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

const setting = (storage: StorageLike) =>
  persistedSetting('page-numbers', 1, parsePageNumberMemory, storage);

const DEFAULT_MEMORY: PageNumberMemory = {
  style: 'page-count',
  custom: '',
  placement: 'footer',
  alignment: 'center',
  fontSize: 10,
  startNumber: 1,
};

describe('remembering the page-number settings', () => {
  const chosen: PageNumberMemory = {
    style: 'custom',
    custom: 'Vol. 2 – {n}',
    placement: 'header',
    alignment: 'right',
    fontSize: 12,
    startNumber: 51,
  };

  it('lives under its own versioned key', () => {
    expect(pageNumberMemory.key).toBe('legion-pdf:page-numbers:v1');
  });

  it('brings back the style, wording, position, alignment, size and start', () => {
    const storage = fakeStorage();
    setting(storage).write(chosen);
    expect(setting(storage).read()).toEqual(chosen);
  });

  it('opens on the code defaults when nothing has been stored', () => {
    expect(parsePageNumberMemory(undefined)).toEqual(DEFAULT_MEMORY);
    expect(formFromMemory(parsePageNumberMemory(undefined))).toEqual(PAGE_NUMBER_START);
  });

  it('opens on the defaults when the store is corrupt', () => {
    const storage = fakeStorage({ 'legion-pdf:page-numbers:v1': '{not json' });
    expect(setting(storage).read()).toEqual(DEFAULT_MEMORY);
    expect(parsePageNumberMemory('Page {n}')).toEqual(DEFAULT_MEMORY);
    expect(parsePageNumberMemory([1, 2])).toEqual(DEFAULT_MEMORY);
  });

  it('refuses values the panel could not show, field by field', () => {
    const memory = parsePageNumberMemory({
      style: 'roman',
      custom: 42,
      placement: 'margin',
      alignment: 'justify',
      fontSize: 400,
      startNumber: -3,
    });
    expect(memory).toEqual(DEFAULT_MEMORY);
  });

  it('never stores a fractional start', () => {
    expect(parsePageNumberMemory({ startNumber: 12.7 }).startNumber).toBe(12);
  });

  it('never remembers the page range', () => {
    const form = { ...PAGE_NUMBER_START, range: '3-9' };
    expect(memoryFromForm(form)).not.toHaveProperty('range');
    expect(formFromMemory(memoryFromForm(form)).range).toBe('all');
  });
});

describe('the Custom wording on disk', () => {
  it('is stored as the template and shown as words', () => {
    const form = { ...PAGE_NUMBER_START, style: 'custom' as const, custom: `p. ${PAGE_WORDS}` };
    const memory = memoryFromForm(form);
    expect(memory.custom).toBe('p. {n}');
    expect(formFromMemory(memory).custom).toBe(`p. ${PAGE_WORDS}`);
  });

  it('falls back to the default style when Custom has no usable wording', () => {
    expect(parsePageNumberMemory({ style: 'custom', custom: '' }).style).toBe('page-count');
    expect(parsePageNumberMemory({ style: 'custom', custom: `{n}${'x'.repeat(80)}` })).toEqual(
      DEFAULT_MEMORY
    );
  });
});

describe('migrating a stored raw template', () => {
  it('maps a template that is a preset to that preset', () => {
    expect(parsePageNumberMemory({ template: 'Page {n} of {total}' }).style).toBe('page-count');
    expect(parsePageNumberMemory({ template: 'Page {n}' }).style).toBe('page');
    expect(parsePageNumberMemory({ template: '{n} of {total}' }).style).toBe('count');
    expect(parsePageNumberMemory({ template: '- {n} -' }).style).toBe('dashes');
  });

  it('maps any other template to Custom, with the codes shown as words', () => {
    const memory = parsePageNumberMemory({ template: '{n}/{total}', placement: 'header' });
    expect(memory).toMatchObject({ style: 'custom', custom: '{n}/{total}', placement: 'header' });
    expect(formFromMemory(memory).custom).toBe(`${PAGE_WORDS}/${TOTAL_WORDS}`);
  });

  it('lets a stored style win over a leftover template', () => {
    expect(parsePageNumberMemory({ style: 'page', template: '- {n} -' }).style).toBe('page');
  });

  it('ignores a blank, too-long or non-text template', () => {
    for (const template of ['  ', 'x'.repeat(65), 7, null]) {
      expect(parsePageNumberMemory({ template })).toEqual(DEFAULT_MEMORY);
    }
  });
});
