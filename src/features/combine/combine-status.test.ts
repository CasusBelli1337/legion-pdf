import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { isStillUnsaved } from './combine-list';
import { CombineStatus } from './combine-status';

const receipt = { docId: 'c1', message: 'Combined 2 files into one 9-page document.' };

function status(sessions: { id: string; filePath: string | null }[]): string {
  return renderToStaticMarkup(
    createElement(CombineStatus, {
      busy: null,
      progress: null,
      receipt,
      notice: null,
      error: null,
      unsaved: isStillUnsaved(sessions, receipt.docId),
      onSave: () => undefined,
      onDismiss: () => undefined,
    })
  );
}

describe('the message after a combine', () => {
  it('says the new document is not saved, for as long as that is true', () => {
    expect(status([{ id: 'c1', filePath: null }])).toContain('has not been saved yet');
  });

  it('goes once the document has a file, and once its tab is closed', () => {
    const other = { id: 'x', filePath: null };
    expect(status([{ id: 'c1', filePath: '/matters/Combined.pdf' }, other])).toBe('');
    expect(status([other])).toBe('');
  });
});
