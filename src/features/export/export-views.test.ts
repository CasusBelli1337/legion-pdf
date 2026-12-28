import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ExportResult } from '@shared/types';
import type { ExportController } from './use-export';

vi.mock('@renderer/features/stamps', async () => import('@renderer/features/stamps/stamp-views'));

const { Destination, ResultNotes, RunControls } = await import('./export-views');

const RESULT: ExportResult = {
  format: 'docx',
  files: ['/out/Motion.docx'],
  pagesExported: 4,
  notes: [],
  receipt: { kept: ['Pleading paper: line 14 stays line 14.'], dropped: [] },
} as unknown as ExportResult;

const controller = {
  state: { docId: 'd', phase: 'done', progress: null, result: RESULT, error: null },
} as unknown as ExportController;

describe('the export pane’s action bar', () => {
  it('says where the dialog will open once this kind of export has been made', () => {
    const lastFolder = 'C:\\Matters\\Ashford\\Exhibits';
    const html = renderToStaticMarkup(
      createElement(Destination, { summary: null, lastFolder, onChoose: () => undefined })
    );
    expect(html).toContain('Opens in “Exhibits”, where the last one went.');
  });

  it('asks where to save until a place is chosen, then names it with a way to change it', () => {
    const ask = renderToStaticMarkup(
      createElement(Destination, { lastFolder: null, summary: null, onChoose: () => undefined })
    );
    expect(ask).toContain('Choose where to save…');
    const chosen = renderToStaticMarkup(
      createElement(Destination, {
        lastFolder: null,
        summary: 'Saves as /out/M.docx',
        onChoose: () => undefined,
      })
    );
    expect(chosen).toContain('Saves as /out/M.docx');
    expect(chosen).toContain('Change…');
    expect(chosen).not.toContain('Choose where to save…');
  });

  it('ends with the result and its Show in folder; the account of the file is up the pane', () => {
    const bar = renderToStaticMarkup(
      createElement(RunControls, { controller, pages: [1], disabled: true, label: 'Export' })
    );
    expect(bar).toContain('Wrote Motion.docx (4 pages)');
    expect(bar).toContain('Show in folder');
    expect(bar).not.toContain('line 14');
    expect(renderToStaticMarkup(createElement(ResultNotes, { result: RESULT }))).toContain(
      'line 14'
    );
  });
});
