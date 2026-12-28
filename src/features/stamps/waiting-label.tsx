/**
 * The small label on work that is on the page but not in the file yet.
 *
 * Said once a page, in the strip of grey above the paper: on the page it hid
 * the words beside the work. It is 12 px tall because that strip is (`py-3`,
 * components/viewer/page-view.tsx). Each kind of work has its own place along
 * the strip, so a page with a mark, a signature and a field shows all three.
 */

const PLACE = {
  redaction: 'left-0',
  signature: 'left-1/2 -translate-x-1/2',
  field: 'right-0',
} as const;

interface WaitingLabelProps {
  kind: keyof typeof PLACE;
  text: string;
}

export function WaitingLabel({ kind, text }: WaitingLabelProps) {
  return (
    <span
      className={`absolute bottom-full ${PLACE[kind]} rounded-t-xs bg-brand-600 px-1.5 text-xs leading-3 font-medium whitespace-nowrap text-text-on-brand`}
    >
      {text}
    </span>
  );
}
