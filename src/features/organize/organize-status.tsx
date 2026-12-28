/**
 * The panel's bottom strip: what is running ("Page 12 of 65"), what just
 * happened, or what went wrong — in that order, and never more than one at a
 * time. The app must always look like it is doing something (UI golden rule 2).
 */

import { progressPercent } from '@shared/progress';
import type { ProgressEvent } from '@shared/types';
import { Button, Notice, PanelActions, pageCounter, Working } from '@renderer/components/panel';

interface OrganizeStatusProps {
  busy: string | null;
  progress: ProgressEvent | null;
  notice: string | null;
  error: string | null;
  onDismiss(): void;
}

/** The panel's action bar, holding only the run's status: Organize's buttons work on a selection. */
export function OrganizeStatus({ busy, progress, notice, error, onDismiss }: OrganizeStatusProps) {
  if (busy !== null) {
    return (
      <PanelActions
        status={
          <Working
            phase={progress?.phase ?? `${busy}…`}
            counter={pageCounter(progress)}
            percent={progressPercent(progress)}
          />
        }
      />
    );
  }
  if (error === null && notice === null) return null;
  return (
    <PanelActions
      status={
        <Notice
          tone={error === null ? 'success' : 'error'}
          action={
            <Button kind="secondary" onClick={onDismiss}>
              Dismiss
            </Button>
          }
        >
          {error ?? notice}
        </Notice>
      }
    />
  );
}
