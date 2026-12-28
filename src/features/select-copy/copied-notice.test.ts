import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { SelectionPayload } from './selection-payload';

vi.mock('../../components/viewer', () => ({ useViewerApi: () => null }));

const { copiedLine } = await import('./copied-notice');
const { passageOn } = await import('./use-passage-shown');

const PAYLOAD = {
  docId: 'd',
  count: { pages: 2, firstPage: 2, lastPage: 3, lines: 4, pagesWithoutText: [] },
  cite: { formatted: '(Chen Decl. 2:27-3:2)' },
} as unknown as SelectionPayload;

describe('what the footer says after a copy', () => {
  it('names the pages and lines on the clipboard, and the cite when it went along', () => {
    expect(copiedLine(PAYLOAD, false)).toBe('Copied pages 2 to 3: 4 lines.');
    expect(copiedLine(PAYLOAD, true)).toBe(
      'Copied pages 2 to 3: 4 lines. The cite (Chen Decl. 2:27-3:2) is with it.'
    );
    expect(copiedLine({ ...PAYLOAD, cite: null }, true)).toBe('Copied pages 2 to 3: 4 lines.');
  });
});

describe('the passage while its source label is typed', () => {
  const rect = { x: 72, y: 600, width: 100, height: 12 };
  const pages = [
    { page: 2, quads: [rect, { ...rect, y: 576 }], text: 'a' },
    { page: 3, quads: [rect], text: 'b' },
  ] as unknown as SelectionPayload['pages'];
  const context = {
    toLocalBox: () => ({ left: 1, top: 2, width: 3, height: 4 }),
  };

  it('stays lit on each page it runs over', () => {
    const drawn = (page: number) =>
      renderToStaticMarkup(createElement(Fragment, null, passageOn({ ...context, page }, pages)));
    expect(drawn(2).match(/data-cited-passage/g)).toHaveLength(2);
    expect(drawn(3).match(/data-cited-passage/g)).toHaveLength(1);
    expect(drawn(4)).toBe('');
  });
});
