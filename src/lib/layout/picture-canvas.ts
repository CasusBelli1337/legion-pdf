import { fixedScaleCanvas } from '../fixed-scale';

export interface Surface {
  context: CanvasRenderingContext2D;
  png(): Promise<Uint8Array>;
  close(): void;
}

/**
 * Null when there can be no canvas of that size: the picture is then left out, as one
 * that cannot be read is. The Node suite hands in its own maker and runs the same code.
 */
export type CanvasMaker = (width: number, height: number) => Surface | null;

export const windowCanvas: CanvasMaker = (width, height) => {
  const surface = fixedScaleCanvas(width, height);
  if (surface === null) return null;
  const { canvas, context } = surface;
  return {
    context,
    async png() {
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return new Uint8Array(await blob.arrayBuffer());
    },
    close() {
      canvas.width = 0;
    },
  };
};
