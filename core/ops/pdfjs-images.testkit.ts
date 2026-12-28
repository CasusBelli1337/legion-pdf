/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * Decodes every picture a page paints with pdfjs, the engine the Legion PDF
 * viewer renders with, and hands back the pixels it would draw. In Node pdfjs
 * uses its own JPEG decoder – the one the viewer also uses for CMYK and YCCK
 * pictures. Loaded through a hand-written minimal interface so no DOM types
 * reach the core zone's tsconfig.
 */

export interface DecodedImage {
  width: number;
  height: number;
  /** pdfjs ImageKind: 1 = 1 bit gray, 2 = RGB, 3 = RGBA. */
  kind: number;
  data: Uint8Array;
}

interface PdfJsImageObject {
  width: number;
  height: number;
  kind: number;
  data: Uint8Array | null;
}

interface PdfJsPage {
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  objs: { get(id: string, callback: (value: PdfJsImageObject) => void): void };
}

interface PdfJsLoadingTask {
  promise: Promise<{ getPage(page: number): Promise<PdfJsPage> }>;
  destroy(): Promise<void>;
}

interface PdfJsModule {
  OPS: { paintImageXObject: number };
  getDocument(parameters: {
    data: Uint8Array;
    isEvalSupported: boolean;
    isOffscreenCanvasSupported: boolean;
    isImageDecoderSupported: boolean;
  }): PdfJsLoadingTask;
}

async function loadPdfJs(): Promise<PdfJsModule> {
  return (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsModule;
}

function imageObject(page: PdfJsPage, id: string): Promise<PdfJsImageObject> {
  return new Promise((resolve) => page.objs.get(id, resolve));
}

/** Every image XObject page 1 paints, decoded, in paint order. */
export async function decodedImages(pdf: Uint8Array): Promise<DecodedImage[]> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(pdf),
    isEvalSupported: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
  });
  try {
    const page = await (await task.promise).getPage(1);
    const { fnArray, argsArray } = await page.getOperatorList();
    const ids = fnArray
      .map((fn, index) => (fn === pdfjs.OPS.paintImageXObject ? argsArray[index]?.[0] : null))
      .filter((id): id is string => typeof id === 'string');
    const images: DecodedImage[] = [];
    for (const id of ids) {
      const { width, height, kind, data } = await imageObject(page, id);
      if (data === null) throw new Error(`pdfjs returned no pixel data for ${id}.`);
      images.push({ width, height, kind, data: Uint8Array.from(data) });
    }
    return images;
  } finally {
    await task.destroy();
  }
}
