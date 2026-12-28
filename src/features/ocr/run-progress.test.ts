import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { fileCounter } from './bulk-ocr-messages';
import { pageLabel } from './ocr-messages';
import { RunProgress } from './ocr-panel-views';

const EVENT = { current: 1, total: 3, phase: 'Reading Exhibit A.pdf' } as never;

describe('RunProgress', () => {
  it('counts files in a run over several files', () => {
    const html = renderToStaticMarkup(
      createElement(RunProgress, { event: EVENT, counterOf: fileCounter })
    );
    expect(html).toContain('File 1 of 3');
    expect(html).not.toContain('Page 1');
  });

  it('counts pages in a run over one document', () => {
    const html = renderToStaticMarkup(
      createElement(RunProgress, { event: EVENT, counterOf: pageLabel })
    );
    expect(html).toContain('Page 1 of 3');
  });
});
