import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession } from '@shared/types';
import { openingLine, useOpening } from './opening';

const open = vi.fn();
vi.stubGlobal('window', { librarius: { file: { open } } });
vi.mock('../components/viewer', () => ({
  finishPrint: vi.fn(),
  forgetTabView: vi.fn(),
  preparePrint: vi.fn(),
  TAB_DRAG_TYPE: 'tab',
}));

const { openPaths } = await import('./document-actions');
const { useAppStore } = await import('./store');
const { OpeningTab } = await import('./shell/tab-bar');

afterEach(() => useAppStore.setState({ sessions: [], activeId: null, error: null }));

const session: DocumentSession = {
  id: 'd1',
  filePath: '/m/Depo.pdf',
  fileName: 'Depo.pdf',
  bytes: new Uint8Array([1]),
  pageCount: 1,
  dirty: false,
};

describe('a file being opened', () => {
  it('is named on screen from the click until its tab exists', async () => {
    open.mockImplementationOnce(async () => {
      expect(useOpening.getState().fileName).toBe('Depo.pdf');
      expect(useAppStore.getState().busy).toBe('Opening Depo.pdf…');
      return session;
    });
    const done = openPaths(['/m/Depo.pdf']);
    // Synchronously: before anything has been read.
    expect(useOpening.getState().fileName).toBe('Depo.pdf');
    expect(await done).toBe(true);
    expect(useOpening.getState().fileName).toBeNull();
  });

  it('is let go when it could not be opened', async () => {
    open.mockRejectedValueOnce(new Error('busy'));
    expect(await openPaths(['/m/Depo.pdf'])).toBe(false);
    expect(useOpening.getState().fileName).toBeNull();
  });

  it('counts when several were chosen, and has a tab of its own', () => {
    expect(openingLine('Depo.pdf', 2, 5)).toBe('Opening 2 of 5: Depo.pdf…');
    const tab = renderToStaticMarkup(createElement(OpeningTab, { fileName: 'Depo.pdf' }));
    expect(tab).toContain('animate-pulse');
    expect(tab).toContain('Depo.pdf');
  });
});
