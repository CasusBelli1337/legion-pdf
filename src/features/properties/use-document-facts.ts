/**
 * Gathers what the Document Properties panel shows for the document in front:
 * the PDF's description fields and page sizes from the pdf.js document the
 * viewer already holds (shared by bytes, so nothing is parsed twice), and which
 * pages carry real text from the main process (the same check Recognize text
 * makes). Every answer is tied to the bytes it was read from, so an edit
 * re-reads rather than showing the previous version's facts.
 */

import { useEffect, useMemo, useState } from 'react';
import { OPS } from 'pdfjs-dist';
import type { DocumentSession, PageSize } from '@shared/types';
import { usePdfDocument } from '../../components/viewer';
import { useSignatureStatus } from '../signed';
import { useFormFieldCount } from '../forms';
import { byteLengthOf } from '../../lib/document-parts';
import type { PDFDocumentProxy } from '../../lib/pdfjs';
import { documentFacts, readInfo } from './document-facts';
import type { FactGroup, PdfInfo } from './document-facts';
import type { FirstPageLook } from './text-facts';
import { useTextCoverage, type TextCoverageState } from '../../lib/use-text-coverage';

interface ReadFrom<T> {
  /** The pdf.js document or the byte array the value was read from. */
  source: unknown;
  value: T;
}

async function readSizes(document: PDFDocumentProxy): Promise<PageSize[]> {
  const sizes: PageSize[] = [];
  for (let page = 1; page <= document.numPages; page += 1) {
    const viewport = (await document.getPage(page)).getViewport({ scale: 1 });
    sizes.push({ width: viewport.width, height: viewport.height });
  }
  return sizes;
}

function usePdfFacts(document: PDFDocumentProxy | null) {
  const [info, setInfo] = useState<ReadFrom<PdfInfo> | null>(null);
  const [sizes, setSizes] = useState<ReadFrom<PageSize[]> | null>(null);
  useEffect(() => {
    if (document === null) return;
    let live = true;
    void document
      .getMetadata()
      .then((metadata) => live && setInfo({ source: document, value: readInfo(metadata.info) }))
      .catch(() => live && setInfo({ source: document, value: {} }));
    void readSizes(document)
      .then((value) => live && setSizes({ source: document, value }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [document]);
  return {
    info: info !== null && info.source === document ? info.value : null,
    sizes: sizes !== null && sizes.source === document ? sizes.value : [],
  };
}

const PICTURE_OPS = new Set<number>([
  OPS.paintImageXObject,
  OPS.paintInlineImageXObject,
  OPS.paintImageXObjectRepeat,
  OPS.paintImageMaskXObject,
]);

async function firstPageLook(document: PDFDocumentProxy): Promise<FirstPageLook> {
  const ops = await (await document.getPage(1)).getOperatorList();
  return ops.fnArray.some((code) => PICTURE_OPS.has(code)) ? 'picture' : 'no-picture';
}

/** Only a document with no text at all is looked at: is page 1 a picture (a scan)? */
function useFirstPageLook(
  document: PDFDocumentProxy | null,
  textPages: TextCoverageState
): FirstPageLook | null {
  const [look, setLook] = useState<ReadFrom<FirstPageLook> | null>(null);
  const noText = typeof textPages === 'object' && textPages.withText === 0;
  useEffect(() => {
    if (document === null || !noText) return;
    let live = true;
    void firstPageLook(document)
      .catch((): FirstPageLook => 'unknown')
      .then((value) => live && setLook({ source: document, value }));
    return () => {
      live = false;
    };
  }, [document, noText]);
  return look !== null && look.source === document ? look.value : null;
}

export function useDocumentFacts(session: DocumentSession): FactGroup[] {
  const { document } = usePdfDocument(session.bytes, session.id);
  const { info, sizes } = usePdfFacts(document);
  const textPages = useTextCoverage(session);
  const firstPage = useFirstPageLook(document, textPages);
  const formFields = useFormFieldCount(session.id);
  const signature = useSignatureStatus(session);
  return useMemo(
    () =>
      documentFacts({
        filePath: session.filePath,
        byteLength: byteLengthOf(session),
        dirty: session.dirty,
        pageCount: session.pageCount,
        info,
        sizes,
        textPages,
        firstPage,
        formFields,
        signature,
      }),
    [firstPage, formFields, info, session, signature, sizes, textPages]
  );
}
