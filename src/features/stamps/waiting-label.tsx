/** The small label on work that is on the page but not in the file yet. Never in the way of a click. */

interface WaitingLabelProps {
  /** Page pixels: the label sits on top of this point. */
  at: { left: number; top: number };
  text: string;
}

export function WaitingLabel({ at, text }: WaitingLabelProps) {
  return (
    <span
      className="absolute -translate-y-full whitespace-nowrap rounded-xs bg-brand-600 px-1.5 py-0.5 text-xs font-medium text-text-on-brand"
      style={{ left: `${at.left}px`, top: `${at.top}px` }}
    >
      {text}
    </span>
  );
}
