/**
 * The bar every long job shows. With a share it fills; with none (`null`, a
 * phase such as "Writing the file…" that has no page count) a band moves
 * along it, so the bar never sits full and still while work goes on. Reduced
 * motion gets a steady half-tone bar instead of the moving band.
 */

interface ProgressBarProps {
  /** 0 to 100, or null for a phase with no count. */
  percent: number | null;
  /** What the bar measures, for a screen reader. */
  label: string;
  size?: 'thin' | 'normal';
}

export function ProgressBar({ percent, label, size = 'normal' }: ProgressBarProps) {
  const height = size === 'thin' ? 'h-1' : 'h-1.5';
  return (
    <div
      className={`${height} w-full overflow-hidden rounded-full bg-armory-interactive`}
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent ?? undefined}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {percent === null ? (
        <div className="progress-indeterminate h-full rounded-full bg-brand-600" />
      ) : (
        <div
          className="h-full rounded-full bg-brand-600 transition-[width] duration-150"
          style={{ width: `${Math.max(percent, 2)}%` }}
        />
      )}
    </div>
  );
}
