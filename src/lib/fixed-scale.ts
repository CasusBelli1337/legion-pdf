/**
 * The same picture of a page on every monitor.
 *
 * pdf.js decides whether to smooth a picture it is enlarging by asking how
 * dense the SCREEN is (`OutputScale.pixelRatio`), even when it draws to a
 * canvas nobody will see. So a scan drawn at 300 DPI for text recognition came
 * out different at 100%, 125% and 250% display scaling, and the same page gave
 * 518 words on one monitor and 515 on another. A redacted page's picture and an
 * exported image differed the same way.
 *
 * A draw that is given `FIXED_SCALE` is answered 1, as on an ordinary screen,
 * for exactly as long as pdf.js is drawing it: pdf.js calls the filter before
 * each instruction and runs a stretch of them without a pause, so the answer
 * is taken back in the microtask that follows. A page being drawn on screen in
 * between still gets the monitor's own answer.
 */

let isDrawingFixed = false;

/** Makes pdf.js ask here. Called once, where pdf.js is set up (./pdfjs.ts). */
export function answerPixelRatioOf(outputScale: { readonly pixelRatio: number }): void {
  Object.defineProperty(outputScale, 'pixelRatio', {
    configurable: true,
    get: (): number => (isDrawingFixed ? 1 : globalThis.devicePixelRatio || 1),
  });
}

function beforeInstruction(): boolean {
  if (!isDrawingFixed) {
    isDrawingFixed = true;
    queueMicrotask(() => {
      isDrawingFixed = false;
    });
  }
  return true;
}

/**
 * The canvas for such a picture. Chromium fits letters to the pixel grid at
 * 100% display scaling and not above it, so a page of typed text came out
 * different too; `geometricPrecision` places them the same way everywhere.
 */
export function fixedScaleCanvas(widthPx: number, heightPx: number) {
  const canvas = new OffscreenCanvas(widthPx, heightPx);
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.textRendering = 'geometricPrecision';
  // pdf.js draws on either kind of canvas; its types name only the one on a page.
  return { canvas, context: context as unknown as CanvasRenderingContext2D };
}

/** Spread into the `render()` of every page picture that leaves the screen. */
export const FIXED_SCALE = { operationsFilter: beforeInstruction } as const;
