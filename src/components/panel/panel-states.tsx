/**
 * The states a panel is in besides "ready": nothing to work on, working, and
 * failed. Every panel shows them the same way, and each one says what is going
 * on and what to do about it.
 *
 * `PanelState` is the whole-panel message (no document, a scan with no text,
 * a service not set up); `Working` is the strip that moves while a job runs
 * (UI golden rule 2: the phase in words, the count, a bar that fills).
 */

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { progressPercent } from '@shared/progress';
import type { ProgressEvent } from '@shared/types';
import { ProgressBar } from '../progress-bar';
import { pageCounter } from './page-counter';
import { TYPE } from './panel-classes';

interface PanelStateProps {
  icon: LucideIcon;
  title: string;
  /** What is going on, and what to do – one or two plain sentences. */
  children: ReactNode;
  /** The button that does the thing the words suggest. */
  action?: ReactNode;
  tone?: 'quiet' | 'error';
}

export function PanelState({
  icon: Icon,
  title,
  children,
  action,
  tone = 'quiet',
}: PanelStateProps) {
  const mark = tone === 'error' ? 'text-danger' : 'text-text-muted';
  return (
    <div
      className="flex flex-col items-start gap-3 p-4"
      role={tone === 'error' ? 'alert' : undefined}
    >
      <span
        className={`flex h-9 w-9 items-center justify-center rounded-full bg-armory-interactive ${mark}`}
      >
        <Icon size={18} aria-hidden />
      </span>
      <div className="flex w-full min-w-0 flex-col gap-1">
        <p className={TYPE.heading}>{title}</p>
        <div className={`${TYPE.body} break-words`}>{children}</div>
      </div>
      {action}
    </div>
  );
}

interface WorkingProps {
  /** What is happening, in words: "Stamping Bates numbers". */
  phase: string;
  /** How far along ("Page 12 / 65"); left out when there is nothing to count. */
  counter?: string;
  /** 0 to 100, or null for a step with no count – a band moves along the bar instead. */
  percent: number | null;
}

/** The strip that moves while a job runs. */
export function Working({ phase, counter, percent }: WorkingProps) {
  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      <div className="flex items-baseline justify-between gap-2">
        <span className={`flex min-w-0 items-center gap-2 ${TYPE.item}`}>
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-brand-500" aria-hidden />
          <span className="min-w-0 truncate">{phase}</span>
        </span>
        {counter !== undefined && counter !== '' && (
          <span className={`shrink-0 tabular-nums ${TYPE.help}`}>{counter}</span>
        )}
      </div>
      <ProgressBar percent={percent} label={phase} />
    </div>
  );
}

/** `Working` for a job that reports pages: its phase, the page count and the share done. */
export function PageWorking({
  label,
  progress,
}: {
  label: string;
  progress: ProgressEvent | null;
}) {
  return (
    <Working
      phase={progress?.phase ?? label}
      counter={pageCounter(progress)}
      percent={progressPercent(progress)}
    />
  );
}
