/**
 * The layers a document PRINTS with, for drawing a page the way paper gets it.
 *
 * A PDF can switch a layer off for viewing and on for printing ("print-only
 * notes"), or the other way round. pdf.js keeps the two apart by its `intent`,
 * but its print intent also changes which comments are drawn, and the paper
 * must show the comments the screen shows. So the page is drawn with the
 * screen's intent and a layer list set to the print states: only the layers
 * differ.
 *
 * Used by Print (the paper matches what other readers print) and by the
 * render proof of Remove hidden information (a removal that changes what
 * prints is put back).
 */

import type { PDFDocumentProxy } from './pdfjs';

type LayerConfig = Awaited<ReturnType<PDFDocumentProxy['getOptionalContentConfig']>>;

interface Group {
  visible: boolean;
}

export async function printLayersOf(pdf: PDFDocumentProxy): Promise<LayerConfig> {
  const config = await pdf.getOptionalContentConfig({ intent: 'display' });
  const print = await pdf.getOptionalContentConfig({ intent: 'print' });
  for (const [id, group] of print as Iterable<[string, Group]>) {
    // `false`: a radio-button set is already settled in the print states being copied.
    config.setVisibility(id, group.visible, false);
  }
  return config;
}
