/** The storage swap against pdf.js's own AnnotationStorage, not a stand-in. */

import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { openBytes } from './layout/node-pipeline.testkit';
import { startWithNotesHidden } from './shared-page';

describe('startWithNotesHidden', () => {
  it('shows pdf.js only the hidden notes, then the viewer its own entries again', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([612, 792]);
    const document = await openBytes(await pdf.save());
    const storage = (document as unknown as PDFDocumentProxy).annotationStorage;
    storage.setValue('311R', { value: 'Daniel R. Ashford' });
    storage.setValue('312R', { value: true });
    const before = storage.serializable;

    const during = startWithNotesHidden(storage, ['9R'], () => storage.serializable.map);

    expect([...(during as Map<string, unknown>)]).toEqual([['9R', { noView: true }]]);
    expect(storage.serializable).toEqual(before);
  });
});
