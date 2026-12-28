/**
 * Watermark strength as the attorney sees it – a percentage on a slider, 5% to
 * 100% in steps of 5 – over the 0 to 1 opacity core draws with. 20% is 0.2.
 */

export const STRENGTH = { min: 5, max: 100, step: 5 } as const;

function onScale(percent: number): number {
  if (!Number.isFinite(percent)) return STRENGTH.min;
  const stepped = Math.round(percent / STRENGTH.step) * STRENGTH.step;
  return Math.min(STRENGTH.max, Math.max(STRENGTH.min, stepped));
}

/** The slider's position for an opacity, to the nearest step. */
export function opacityToPercent(opacity: number): number {
  return onScale(opacity * 100);
}

/** The opacity a slider position stands for; exact, so 20% sends 0.2. */
export function percentToOpacity(percent: number): number {
  return onScale(percent) / 100;
}
