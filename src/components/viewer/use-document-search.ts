/**
 * ViewerApi.findText and ViewerApi.surveyText, wired to pdfjs through the
 * document's one text service (`lib/glyphs/document-text.ts`). Text is read
 * page by page and remembered for the life of the document, so the second
 * search of a long deposition is instant. Progress is reported per page: a
 * 500-page search must show movement, never a frozen bar.
 */

import { useEffect } from 'react';
import type { PDFDocumentProxy } from '../../lib/pdfjs';
import { documentTextOf } from '../../lib/glyphs/document-text';
import { countPartWordBoxes, surveyDocument } from './document-survey';
import { noteSearchable } from './text-on-screen';
import type { ViewerController } from './viewer-controller';

export function useDocumentSearch(
  document: PDFDocumentProxy | null,
  controller: ViewerController
): void {
  useEffect(() => {
    if (document === null) return;
    const text = documentTextOf(document);
    const detachSearch = controller.attachSearch((query, options, onProgress) =>
      surveyDocument(text, query, options, onProgress)
    );
    const detachPartWords = controller.attachPartWords((boxes) => countPartWordBoxes(text, boxes));
    noteSearchable(document);
    return () => {
      detachSearch();
      detachPartWords();
    };
  }, [controller, document]);
}
