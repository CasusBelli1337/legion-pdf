/**
 * The panel's bottom strip: what is running ("Reading pages - page 12 of 65"),
 * what just happened, or what went wrong — in that order, never two at once.
 * The app must always look like it is doing something (UI golden rule 2).
 */

import { progressPercent } from '@shared/progress';
import type { ProgressEvent } from '@shared/types';
import { Button, Notice, pageCounter, Working } from '@renderer/components/panel';
import type { CombineReceipt } from './combine-store';

interface CombineStatusProps {
  busy: string | null;
  progress: ProgressEvent | null;
  receipt: CombineReceipt | null;
  /** True while the combined document is open with no file of its own. */
  unsaved: boolean;
  notice: string | null;
  error: string | null;
  onSave(docId: string): void;
  onDismiss(): void;
}

const UNSAVED = 'The combined document is open in its own tab and has not been saved yet.';

/** Shown in the panel's action bar, above the buttons. */
export function CombineStatus({
  busy,
  progress,
  receipt,
  notice,
  error,
  unsaved,
  ...on
}: CombineStatusProps) {
  if (busy !== null) {
    return (
      <Working
        phase={progress?.phase ?? `${busy}…`}
        counter={pageCounter(progress)}
        percent={progressPercent(progress)}
      />
    );
  }
  if (receipt !== null && unsaved) {
    return (
      <Notice
        tone="success"
        action={
          <Button kind="secondary" onClick={() => on.onSave(receipt.docId)}>
            Save As…
          </Button>
        }
      >
        {receipt.message} {UNSAVED}
      </Notice>
    );
  }
  if (error === null && notice === null) return null;
  return (
    <Notice
      tone={error === null ? 'note' : 'error'}
      action={
        <Button kind="secondary" onClick={on.onDismiss}>
          Dismiss
        </Button>
      }
    >
      {error ?? notice}
    </Notice>
  );
}
