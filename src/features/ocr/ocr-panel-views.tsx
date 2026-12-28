/**
 * The panel's presentational pieces. Armory tokens only — no hardcoded colours,
 * no emojis. Movement is mandatory: while a run is going the pulse, the bar and
 * the page counter all move together (UI golden rules 2 and 7).
 */

import type { OcrRunDetail, ProgressEvent } from '@shared/types';
import { progressPercent } from '@shared/progress';
import { Button, Notice, PanelText, TYPE, Working } from '@renderer/components/panel';
import { runReceipt } from './ocr-messages';

export function PanelNotice({ children }: { children: string }) {
  return <PanelText>{children}</PanelText>;
}

export function StatusLine({ label, tone }: { label: string; tone: 'idle' | 'busy' | 'done' }) {
  const dot = {
    idle: 'bg-text-muted',
    busy: 'animate-pulse bg-brand-500',
    done: 'bg-status-operational',
  }[tone];
  return (
    <div className="flex items-center gap-2" data-working={tone === 'busy' || undefined}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
      <span className={TYPE.item}>{label}</span>
    </div>
  );
}

interface RunProgressProps {
  event: ProgressEvent | null;
  /** What the run counts: pages of one document, or files of a set. */
  counterOf(event: ProgressEvent | null): string;
}

export function RunProgress({ event, counterOf }: RunProgressProps) {
  return (
    <div className="flex flex-col gap-1">
      <Working
        phase={event?.phase ?? 'Starting…'}
        counter={counterOf(event)}
        percent={progressPercent(event)}
      />
      {event?.message !== undefined && <p className={TYPE.help}>{event.message}</p>}
    </div>
  );
}

export function RunReceipt({ detail }: { detail: OcrRunDetail }) {
  return (
    <Notice tone="success" title="Recognition complete">
      <p>{runReceipt(detail)}</p>
      <p className={`mt-1 ${TYPE.help}`}>
        The text sits invisibly under the scan, so the page looks exactly the same. Save the
        document to keep it.
      </p>
    </Notice>
  );
}

export function ErrorNotice({ message }: { message: string }) {
  return <Notice tone="error">{message}</Notice>;
}

interface ActionButtonProps {
  label: string;
  onClick(): void;
  disabled?: boolean;
  variant?: 'primary' | 'quiet';
}

export function ActionButton({ label, onClick, disabled, variant = 'primary' }: ActionButtonProps) {
  return (
    <Button
      kind={variant === 'primary' ? 'primary' : 'secondary'}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}
