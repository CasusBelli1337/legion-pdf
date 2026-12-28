/**
 * The watermark's strength: a slider in percent, Lighter at the left end and
 * Darker at the right, over the 0 to 1 opacity core draws with
 * (./watermark-strength). A native range, so the arrow keys, Home and End work.
 */

import { SPACE, TYPE } from '@renderer/components/panel';
import { STRENGTH, opacityToPercent, percentToOpacity } from './watermark-strength';

interface StrengthFieldProps {
  opacity: number;
  onChange(opacity: number): void;
}

export function StrengthField({ opacity, onChange }: StrengthFieldProps) {
  const percent = opacityToPercent(opacity);
  return (
    <label className={SPACE.field}>
      <span className="flex items-baseline justify-between gap-2">
        <span className={TYPE.label}>Strength</span>
        <span className={`${TYPE.label} tabular-nums`} aria-hidden>
          {percent}%
        </span>
      </span>
      <input
        type="range"
        min={STRENGTH.min}
        max={STRENGTH.max}
        step={STRENGTH.step}
        value={percent}
        aria-valuetext={`${percent}%`}
        onChange={(event) => onChange(percentToOpacity(Number(event.target.value)))}
        className="h-4 w-full cursor-pointer accent-brand-600"
      />
      <span className={`flex justify-between ${TYPE.help}`} aria-hidden>
        <span>Lighter</span>
        <span>Darker</span>
      </span>
    </label>
  );
}
