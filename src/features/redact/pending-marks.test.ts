import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { RedactionBox } from '@shared/types';
import type { PageOverlayContext } from '@renderer/components/viewer';
import { PendingMarks } from './mark-overlay';
import { waitingMarks } from './use-pending-marks';

vi.mock('@renderer/components/viewer', () => ({ useViewerApi: () => null }));

const marks: RedactionBox[] = [
  { id: 'm1', page: 1, rect: { x: 10, y: 20, width: 30, height: 12 } },
  { id: 'm2', page: 2, rect: { x: 10, y: 20, width: 30, height: 12 } },
  { id: 'm3', page: 2, rect: { x: 10, y: 90, width: 30, height: 12 } },
];
const context = {
  page: 2,
  toLocalBox: ({ x, y, width, height }: RedactionBox['rect']) => ({
    left: x,
    top: y,
    width,
    height,
  }),
} as unknown as PageOverlayContext;

describe('marks waiting to be applied', () => {
  const open = { activeId: 'd1', markedDocId: 'd1', marks };

  it.each([null, 'bates', 'stamps'])('stay on the page with %s open', (activeToolId) => {
    expect(waitingMarks({ ...open, activeToolId })).toBe(marks);
  });

  it('are left to the Redact panel while it is open, and never drawn on another document', () => {
    expect(waitingMarks({ ...open, activeToolId: 'redact' })).toEqual([]);
    expect(waitingMarks({ ...open, activeToolId: null, activeId: 'd2' })).toEqual([]);
  });

  it('are drawn on their own page, dashed, and say once that they are not applied', () => {
    const html = renderToStaticMarkup(createElement(PendingMarks, { context, marks }));
    expect(html.match(/border-dashed/g)).toHaveLength(2);
    expect(html.match(/Marked – not redacted yet/g)).toHaveLength(1);
    expect(html).not.toContain('pointer-events-auto');
  });

  it('keep their label off the paper, where it cannot hide words', () => {
    const html = renderToStaticMarkup(createElement(PendingMarks, { context, marks }));
    expect(html).toMatch(/<span class="absolute bottom-full [^"]*">Marked – not redacted yet/);
    const none = createElement(PendingMarks, { context: { ...context, page: 9 }, marks });
    expect(renderToStaticMarkup(none)).toBe('');
  });
});
