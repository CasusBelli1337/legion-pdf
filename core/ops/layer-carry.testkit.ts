/** TEST SUPPORT ONLY: which lines of a page have ink when it is drawn, by the baseline of each. */

import type { DrawnFor } from './scrub-render-port';
import { nodeRenderPort } from './scrub-render.testkit';

export async function inkOnLines(
  bytes: Uint8Array,
  page: number,
  baselines: readonly number[],
  drawnFor: DrawnFor
): Promise<boolean[]> {
  const file = await nodeRenderPort.open(bytes);
  try {
    // One pixel a point; the pages of these tests are 300 points high.
    const { samples, widthPx, heightPx, channels } = await file.picture(page, 72, 'none', drawnFor);
    return baselines.map((baseline) => {
      const top = heightPx - baseline - 10;
      for (let at = top * widthPx; at < (top + 12) * widthPx; at += 1) {
        if ((samples[at * channels] ?? 255) < 128) return true;
      }
      return false;
    });
  } finally {
    await file.close();
  }
}
