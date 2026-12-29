import type { RasterFrame } from './types';

/** Both the application and the Node drawing port read this off the page they rendered. */
export function rasterFrame(
  page: Omit<RasterFrame, 'viewport'>,
  viewport: RasterFrame['viewport']
): RasterFrame {
  const { ref, view, rotate, userUnit } = page;
  const { width, height } = viewport;
  return { ref, view, rotate, userUnit, viewport: { width, height } };
}
