/**
 * How many canvas pixels one page on screen may take.
 *
 * A Letter page at 800% on a high-DPI screen is 124 million pixels, about 500 MB
 * for each of the page's two canvases. Past the budget the page is drawn smaller
 * and CSS, which already sizes both canvases to the page box, scales it up.
 */

/**
 * 32 million pixels, 128 MB a canvas. A Letter page stays pixel-sharp to about
 * 400% on a high-DPI screen and to 800% on an ordinary one.
 */
export const MAX_CANVAS_PIXELS = 32_000_000;

/** Past 2x the eye gains nothing on a page of text. */
const MAX_DEVICE_RATIO = 2;

/** Canvas pixels per CSS pixel for a page box of this size. */
export function canvasRatioFor(
  cssWidth: number,
  cssHeight: number,
  devicePixelRatio: number
): number {
  const wanted = Math.min(devicePixelRatio || 1, MAX_DEVICE_RATIO);
  const affordable = Math.sqrt(MAX_CANVAS_PIXELS / (cssWidth * cssHeight));
  return Math.min(wanted, affordable);
}
